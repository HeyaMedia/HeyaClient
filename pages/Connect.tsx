import { Image, Text, View } from "nsh";
import { t } from "../i18n";
import mark from "../assets/mark.svg";
import { Page } from "../components/Layout";
import { firstAccount, SignInForm } from "./admin/Server";
import { ink, inset, rounding, slab, type, width } from "../theme";

export function Connect() {
  const narrow = () => width() < 980;
  return (
    <Page flush>
      <View
        style={{
          flexDirection: narrow() ? "column" : "row",
          alignItems: narrow() ? "stretch" : "center",
          alignSelf: "center",
          width: "100%",
          maxWidth: narrow() ? 640 : 1180,
          paddingHorizontal: inset(),
          paddingTop: narrow() ? 28 : 80,
          paddingBottom: 52,
          gap: narrow() ? 24 : 64,
        }}
      >
        <View style={{ flex: narrow() ? undefined : 1, gap: 16 }}>
          <Image src={mark} style={{ width: 62, height: 54 }} />
          <Text style={[type.display, { fontSize: narrow() ? 32 : 46 }]}>
            {t("Connect to Heya")}
          </Text>
          <Text style={[type.body, { color: ink.secondary, maxWidth: 410, lineHeight: 24 }]}>
            {t(
              "Sign in with your server account to browse your libraries and pick up where you left off.",
            )}
          </Text>
        </View>
        <View
          style={{
            width: narrow() ? "100%" : "55%",
            padding: width() < 500 ? 16 : 28,
            gap: 20,
            backgroundColor: ink.surface,
            ...slab(),
            ...rounding.card,
          }}
        >
          <Text style={type.section}>
            {firstAccount() ? t("Create the administrator") : t("Sign in")}
          </Text>
          <SignInForm />
        </View>
      </View>
    </Page>
  );
}
