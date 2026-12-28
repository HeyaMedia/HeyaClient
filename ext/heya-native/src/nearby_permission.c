// Bonjour reports an explicit policy denial even when a multicast socket
// gives the discovery code an empty list.
#include <dns_sd.h>
#include <poll.h>
#include <stdbool.h>
#include <stddef.h>

static void browse_reply(DNSServiceRef browser, DNSServiceFlags flags, uint32_t interface,
                         DNSServiceErrorType error, const char *name, const char *type,
                         const char *domain, void *data) {
    (void)browser;
    (void)flags;
    (void)interface;
    (void)name;
    (void)type;
    (void)domain;
    if (error == kDNSServiceErr_PolicyDenied) {
        *(bool *)data = true;
    }
}

bool heya_local_network_denied(void) {
    DNSServiceRef browser = NULL;
    bool denied = false;
    DNSServiceErrorType error =
        DNSServiceBrowse(&browser, 0, 0, "_googlecast._tcp", "local.", browse_reply, &denied);
    if (error != kDNSServiceErr_NoError) {
        return error == kDNSServiceErr_PolicyDenied;
    }
    struct pollfd ready = { .fd = DNSServiceRefSockFD(browser), .events = POLLIN };
    if (poll(&ready, 1, 2000) > 0 && (ready.revents & POLLIN)) {
        error = DNSServiceProcessResult(browser);
        denied = denied || error == kDNSServiceErr_PolicyDenied;
    }
    DNSServiceRefDeallocate(browser);
    return denied;
}
