import type { Client } from "@osdk/client";
import { useEffect } from "react";
import { OsdkProvider } from "@osdk/react";
import { OsdkThemeProvider } from "@osdk/react-components/experimental/theme";
import { bind_native } from "@awai/ui/react";
import type { AwaiHost } from "./awai-osdk/host.js";
import type { LocalOntologyEngine } from "./awai-osdk/engine.js";
import type { MurakumoAgentChatClient } from "./awai-osdk/murakumo.js";
import { AwaiProvider } from "./awai-osdk/osdk.js";
import { YoroScreen } from "./YoroScreen.js";

export interface AppProps {
  client: Client;
  engine: LocalOntologyEngine;
  host: AwaiHost;
  murakumo?: MurakumoAgentChatClient;
  me: string;
}

export function App({ client, engine, host, murakumo, me }: AppProps) {
  useEffect(() => bind_native(document.documentElement), []);
  return (
    <OsdkThemeProvider defaultTheme="system">
      <OsdkProvider client={client}>
        <AwaiProvider client={client} engine={engine} host={host} murakumo={murakumo} me={me}>
          <YoroScreen />
        </AwaiProvider>
      </OsdkProvider>
    </OsdkThemeProvider>
  );
}
