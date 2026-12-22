// The NSH GPU view remains the SDR renderer. Its macOS child owns a separate
// Metal layer so HDR samples never pass through an 8-bit compositor texture.
#define GL_SILENCE_DEPRECATION
#import <AppKit/AppKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <IOSurface/IOSurface.h>
#import <OpenGL/gl3.h>
#import <OpenGL/CGLIOSurface.h>
#import <stdatomic.h>

// The active window is a preflight hint only. The component uses its own
// window's screen, including after a move, fullscreen transition or hotplug.
static atomic_bool activeDisplay;
static void observeScreen(void) {
    NSWindow *window = NSApp.keyWindow ?: NSApp.mainWindow;
    atomic_store(&activeDisplay, window.screen.maximumPotentialExtendedDynamicRangeColorComponentValue > 1.0);
}

void heya_edr_watch(void) {
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        dispatch_async(dispatch_get_main_queue(), ^{
            observeScreen();
            for (NSString *name in @[NSWindowDidBecomeKeyNotification, NSWindowDidChangeScreenNotification,
                                     NSApplicationDidChangeScreenParametersNotification]) {
                [NSNotificationCenter.defaultCenter addObserverForName:name object:nil queue:NSOperationQueue.mainQueue
                    usingBlock:^(NSNotification *note) { observeScreen(); }];
            }
        });
    });
}

bool heya_edr_available(void) { return atomic_load(&activeDisplay); }

// AppKit only touches the view on the main thread. The rendering thread
// retains the output independently until the last GPU command finishes.
@interface HeyaEDROutput : NSObject
@property(nonatomic, strong) CAMetalLayer *metal;
@property(atomic) BOOL capable;
@property(atomic) BOOL failed;
@property(atomic) double headroom;
@property(atomic) double sampledPeak;
@property(atomic) BOOL visible;
@property(atomic) uint64_t epoch;
@end
@implementation HeyaEDROutput
@end

@interface HeyaEDRView : NSView
@property(nonatomic, strong) HeyaEDROutput *output;
@property(nonatomic, strong) NSTimer *headroomTimer;
@end

@implementation HeyaEDRView
- (NSView *)hitTest:(NSPoint)point { return nil; }
- (BOOL)isOpaque { return NO; }
- (void)updateDisplay {
    NSScreen *screen = self.window.screen;
    self.output.headroom = screen.maximumExtendedDynamicRangeColorComponentValue;
    self.output.capable = self.output.metal.device != nil && screen.maximumPotentialExtendedDynamicRangeColorComponentValue > 1;
}
- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];
    [self.headroomTimer invalidate];
    self.headroomTimer = nil;
    [self updateDisplay];
    if (!self.window) return;
    __weak HeyaEDRView *weakView = self;
    // The display can change its EDR budget without a window move. Sampling
    // this property never asks the player to decode or redraw a paused frame.
    self.headroomTimer = [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *timer) {
        HeyaEDRView *view = weakView;
        if (!view) { [timer invalidate]; return; }
        [view updateDisplay];
    }];
}
- (void)viewDidChangeBackingProperties {
    [super viewDidChangeBackingProperties];
    [self updateDisplay];
}
- (void)dealloc { [_headroomTimer invalidate]; }
@end

void *heya_edr_view(void **retainedOutput) {
    HeyaEDRView *view = [[HeyaEDRView alloc] initWithFrame:NSZeroRect];
    HeyaEDROutput *output = [HeyaEDROutput new];
    CAMetalLayer *metal = [CAMetalLayer layer];
    // The cached pipeline and all textures must belong to this same device.
    static id<MTLDevice> device;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ device = MTLCreateSystemDefaultDevice(); });
    metal.device = device;
    metal.pixelFormat = MTLPixelFormatRGBA16Float;
    metal.opaque = YES;
    metal.opacity = 0;
    metal.allowsNextDrawableTimeout = YES;
    CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceExtendedLinearITUR_2020);
    if (space) {
        metal.colorspace = space;
        CGColorSpaceRelease(space);
    } else {
        output.failed = YES;
    }
    output.metal = metal;
    view.output = output;
    // AppKit can repaint the host's backing layer on focus and hover changes.
    // Keep the drawable in its own layer, outside those backing-store updates.
    view.wantsLayer = YES;
    metal.frame = view.bounds;
    metal.autoresizingMask = kCALayerWidthSizable | kCALayerHeightSizable;
    metal.actions = @{@"contents": NSNull.null, @"bounds": NSNull.null, @"position": NSNull.null};
    [view.layer addSublayer:metal];
    output.sampledPeak = -1;
    *retainedOutput = (__bridge_retained void *)output;
    return (__bridge_retained void *)view;
}

void heya_edr_release(void *pointer) { CFRelease(pointer); }
bool heya_edr_capable(void *pointer) {
    HeyaEDROutput *out = (__bridge HeyaEDROutput *)pointer;
    return out.capable && !out.failed;
}
double heya_edr_headroom(void *pointer) { return [(__bridge HeyaEDROutput *)pointer headroom]; }
bool heya_edr_visible(void *pointer) { return [(__bridge HeyaEDROutput *)pointer visible]; }
double heya_edr_sampled_peak(void *pointer) { return [(__bridge HeyaEDROutput *)pointer sampledPeak]; }

void heya_edr_hide(void *pointer) {
    HeyaEDROutput *out = (__bridge HeyaEDROutput *)pointer;
    out.epoch++;
    out.visible = NO;
    out.sampledPeak = -1;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (out.visible) return;
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        out.metal.opacity = 0;
        out.metal.wantsExtendedDynamicRangeContent = NO;
        [CATransaction commit];
    });
}

// libmpv outputs full-range BT.2020 PQ, including for HLG input. The shader
// converts ST 2084 to linear BT.2020 with 1.0 = 100 nits. Core Animation
// then fits highlights to the screen's current EDR budget, even while paused.
static NSString *const pqShader = @"#include <metal_stdlib>\n"
    "using namespace metal;\n"
    "vertex float4 vertexMain(uint i [[vertex_id]]) {\n"
    "    return float4(i == 1 ? 3.0 : -1.0, i == 2 ? 3.0 : -1.0, 0, 1);\n"
    "}\n"
    "half3 linearRGB(float3 rgb) {\n"
    "    float3 pq = saturate(rgb);\n"
    "    float3 p = pow(pq, float3(32.0 / 2523.0));\n"
    "    float3 l = max(p - 3424.0/4096.0, 0.0) / (2413.0/128.0 - 2392.0/128.0 * p);\n"
    "    return half3(100.0 * pow(l, float3(16384.0 / 2610.0)));\n"
    "}\n"
    "fragment half4 pqToLinear(float4 point [[position]], texture2d<float, access::read> src [[texture(0)]]) {\n"
    "    uint2 pixel = min(uint2(point.xy), uint2(src.get_width()-1, src.get_height()-1));\n"
    "    return half4(linearRGB(src.read(pixel).rgb), 1.0h);\n"
    "}\n"
    "kernel void samplePeak(uint2 i [[thread_position_in_grid]], texture2d<float, access::read> src [[texture(0)]],\n"
    "                       device atomic_uint *peak [[buffer(0)]]) {\n"
    "    uint2 pixel = (2u*i+1u) * uint2(src.get_width(),src.get_height()) / uint2(128,72);\n"
    "    float3 rgb = float3(linearRGB(src.read(pixel).rgb));\n"
    "    float y = dot(rgb, float3(0.2627, 0.6780, 0.0593));\n"
    "    if (isfinite(y)) atomic_fetch_max_explicit(peak, as_type<uint>(y), memory_order_relaxed);\n"
    "}\n";

// All OpenGL state and the three IOSurfaces belong to libmpv's render
// thread. A texture is reused only after Metal has finished reading it.
@interface HeyaHDRFrame : NSObject {
@public
    GLuint texture, fbo;
    IOSurfaceRef surface;
    id<MTLTexture> input;
    id<MTLCommandBuffer> fence;
}
@end
@implementation HeyaHDRFrame
- (void)dealloc {
    [fence waitUntilCompleted];
    if (fbo) glDeleteFramebuffers(1, &fbo);
    if (texture) glDeleteTextures(1, &texture);
    if (surface) CFRelease(surface);
}
@end

@interface HeyaHDRRenderer : NSObject
@property(nonatomic, strong) HeyaEDROutput *output;
@property(nonatomic, strong) id<MTLCommandQueue> queue;
@property(nonatomic, strong) id<MTLRenderPipelineState> pipeline;
@property(nonatomic, strong) id<MTLComputePipelineState> meter;
@property(nonatomic) CFTimeInterval nextSample;
@property(nonatomic, strong) NSMutableArray<HeyaHDRFrame *> *frames;
@property(nonatomic) NSUInteger slot;
@property(nonatomic) CGSize size;
@property(nonatomic) float peak;
@end
@implementation HeyaHDRRenderer
@end

void *heya_edr_renderer(void *pointer) {
    @autoreleasepool {
        HeyaEDROutput *out = (__bridge HeyaEDROutput *)pointer;
        id<MTLDevice> device = out.metal.device;
        // All views use the system default GPU. Reuse its compiled shaders across titles.
        static id<MTLRenderPipelineState> pipeline;
        static id<MTLComputePipelineState> meter;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            NSError *error = nil;
            id<MTLLibrary> library = [device newLibraryWithSource:pqShader options:nil error:&error];
            MTLRenderPipelineDescriptor *desc = [MTLRenderPipelineDescriptor new];
            desc.vertexFunction = [library newFunctionWithName:@"vertexMain"];
            desc.fragmentFunction = [library newFunctionWithName:@"pqToLinear"];
            desc.colorAttachments[0].pixelFormat = MTLPixelFormatRGBA16Float;
            if (desc.vertexFunction && desc.fragmentFunction)
                pipeline = [device newRenderPipelineStateWithDescriptor:desc error:&error];
            if (!pipeline) NSLog(@"Heya HDR Metal pipeline unavailable: %@", error.localizedDescription);
            id<MTLFunction> sample = [library newFunctionWithName:@"samplePeak"];
            if (sample) meter = [device newComputePipelineStateWithFunction:sample error:NULL];
        });
        HeyaHDRRenderer *renderer = [HeyaHDRRenderer new];
        renderer.output = out;
        renderer.queue = [device newCommandQueue];
        renderer.frames = [NSMutableArray new];
        renderer.pipeline = pipeline;
        renderer.meter = meter;
        if (!renderer.pipeline || !renderer.queue) {
            out.failed = YES;
            return NULL;
        }
        return (__bridge_retained void *)renderer;
    }
}

static HeyaHDRFrame *makeFrame(id<MTLDevice> device, unsigned width, unsigned height) {
    HeyaHDRFrame *frame = [HeyaHDRFrame new];
    frame->surface = IOSurfaceCreate((__bridge CFDictionaryRef)@{
        (id)kIOSurfaceWidth: @(width), (id)kIOSurfaceHeight: @(height),
        (id)kIOSurfaceBytesPerElement: @8,
        (id)kIOSurfaceBytesPerRow: @(IOSurfaceAlignProperty(kIOSurfaceBytesPerRow, (size_t)width * 8)),
        (id)kIOSurfacePixelFormat: @((uint32_t)'RGhA')
    });
    if (!frame->surface) return nil;
    glGenTextures(1, &frame->texture);
    glBindTexture(GL_TEXTURE_RECTANGLE, frame->texture);
    CGLError status = CGLTexImageIOSurface2D(CGLGetCurrentContext(), GL_TEXTURE_RECTANGLE, GL_RGBA16F,
        width, height, GL_RGBA, GL_HALF_FLOAT, frame->surface, 0);
    glBindTexture(GL_TEXTURE_RECTANGLE, 0);
    if (status != kCGLNoError) return nil;
    glGenFramebuffers(1, &frame->fbo);
    glBindFramebuffer(GL_FRAMEBUFFER, frame->fbo);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_RECTANGLE, frame->texture, 0);
    GLenum complete = glCheckFramebufferStatus(GL_FRAMEBUFFER);
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    if (complete != GL_FRAMEBUFFER_COMPLETE) return nil;
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA16Float
        width:width height:height mipmapped:NO];
    desc.usage = MTLTextureUsageShaderRead;
    frame->input = [device newTextureWithDescriptor:desc iosurface:frame->surface plane:0];
    return frame->input ? frame : nil;
}

unsigned heya_edr_begin(void *pointer, unsigned width, unsigned height, float peak) {
    @autoreleasepool {
        HeyaHDRRenderer *renderer = (__bridge HeyaHDRRenderer *)pointer;
        CAMetalLayer *metal = renderer.output.metal;
        CGSize size = CGSizeMake(width, height);
        if (!CGSizeEqualToSize(renderer.size, size)) {
            [renderer.frames removeAllObjects];
            renderer.size = size;
            renderer.slot = 0;
        }
        if (renderer.frames.count <= renderer.slot) {
            HeyaHDRFrame *frame = makeFrame(metal.device, width, height);
            if (!frame) { renderer.output.failed = YES; return 0; }
            [renderer.frames addObject:frame];
        }
        HeyaHDRFrame *frame = renderer.frames[renderer.slot];
        [frame->fence waitUntilCompleted];
        if (frame->fence.status == MTLCommandBufferStatusError) { renderer.output.failed = YES; return 0; }
        frame->fence = nil;
        if (renderer.peak != peak || !CGSizeEqualToSize(metal.drawableSize, size) || !metal.wantsExtendedDynamicRangeContent) {
            [CATransaction begin];
            [CATransaction setDisableActions:YES];
            metal.drawableSize = size;
            metal.wantsExtendedDynamicRangeContent = YES;
            metal.EDRMetadata = [CAEDRMetadata HDR10MetadataWithMinLuminance:0.005 maxLuminance:peak opticalOutputScale:100];
            [CATransaction commit];
            renderer.peak = peak;
        }
        return frame->fbo;
    }
}

bool heya_edr_present(void *pointer) {
    @autoreleasepool {
        HeyaHDRRenderer *renderer = (__bridge HeyaHDRRenderer *)pointer;
        HeyaEDROutput *out = renderer.output;
        uint64_t epoch = out.epoch;
        HeyaHDRFrame *frame = renderer.frames[renderer.slot];
        glFinish();
        id<CAMetalDrawable> drawable = [out.metal nextDrawable];
        if (!drawable) return false;
        MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
        pass.colorAttachments[0].texture = drawable.texture;
        pass.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        pass.colorAttachments[0].storeAction = MTLStoreActionStore;
        id<MTLCommandBuffer> command = [renderer.queue commandBuffer];
        id<MTLRenderCommandEncoder> encoder = [command renderCommandEncoderWithDescriptor:pass];
        if (!encoder) { out.failed = YES; return false; }
        [encoder setRenderPipelineState:renderer.pipeline];
        [encoder setFragmentTexture:frame->input atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [encoder endEncoding];
        // Sample 64 × 36 points once per second through the same PQ conversion.
        // Only a single float crosses back to the CPU, after GPU completion.
        CFTimeInterval now = CACurrentMediaTime();
        if (renderer.meter && now >= renderer.nextSample) {
            renderer.nextSample = now + 1;
            uint32_t zero = 0;
            id<MTLBuffer> peak = [out.metal.device newBufferWithBytes:&zero length:sizeof(zero)
                                                            options:MTLResourceStorageModeShared];
            id<MTLComputeCommandEncoder> meter = peak ? [command computeCommandEncoder] : nil;
            if (meter) {
                [meter setComputePipelineState:renderer.meter];
                [meter setTexture:frame->input atIndex:0];
                [meter setBuffer:peak offset:0 atIndex:0];
                [meter dispatchThreadgroups:MTLSizeMake(8, 9, 1) threadsPerThreadgroup:MTLSizeMake(8, 4, 1)];
                [meter endEncoding];
                [command addCompletedHandler:^(id<MTLCommandBuffer> finished) {
                    if (finished.status == MTLCommandBufferStatusCompleted && out.epoch == epoch)
                        out.sampledPeak = *(const float *)peak.contents;
                }];
            }
        }
        [command presentDrawable:drawable];
        if (!out.visible) {
            [command addCompletedHandler:^(id<MTLCommandBuffer> completed) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (out.epoch != epoch || !out.capable) return;
                    if (completed.status == MTLCommandBufferStatusError) { out.failed = YES; return; }
                    [CATransaction begin];
                    [CATransaction setDisableActions:YES];
                    out.metal.opacity = 1;
                    out.visible = YES;
                    [CATransaction commit];
                });
            }];
        }
        frame->fence = command;
        [command commit];
        renderer.slot = (renderer.slot + 1) % 3;
        return true;
    }
}
