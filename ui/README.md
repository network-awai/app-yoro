# よろ (app-yoro) — screens

The screens of the main flows, on the app's own Ontology SDK (codex:awai-apps-ui-osdk). Every Action and Function of `../osdk` is reachable from a screen (`test/unit/reachability.test.ts`).

- **チャット**: spaces and direct messages with unread counts (`unreadSpaces`); new space or DM.
- **スペース**: messages and threads (`threadMessages`), reactions, mentions (@全員 / @member), edit, retract, delete; marks read on open; join when invited.
- **メンバー** (`spaceMembers`): roles, leave or remove, notification level; members added from 連絡先 behind the consent step.
- **設定**: name, description, external members, archive, delete.
- **メンション** (`mentionsOfMe`) and **検索** (`searchMessages`).
- **エージェントチャット** (`Space` `spaceType: "agent-chat"`, `Message` `messageRole: "agent"`): in-repo OSDK + Murakumo interface (`../osdk/murakumo.mts` + `src/awai-osdk/murakumo.ts`), fail-closed when Murakumo is unconfigured or unavailable (default egress off under ADR-2608130100, zero external proxy fallback, ADR-0093 secret checks).

## How it is built

- The screens read and write only through the generated OSDK client in `../osdk/sdk` (alias `@yoro/osdk`), with the `@osdk/react` hooks (`useOsdkObjects`, `useOsdkAction`, `useOsdkFunction`). There is no hand-written fetch and no second data model.
- The data lives in an on-device ontology runtime (`src/runtime.ts` → `src/awai-osdk/engine.ts`): the app's own `ontology.json`, domain rules and Functions behind a Foundry v2 REST shim at a fixed `*.invalid` origin, with the action journal kept in local storage. Any other origin is refused, and the Android app has no INTERNET permission.
- Sharing or sending goes through the app's KOTOBA-164 consent rule (`../osdk/consent.mts`): the screen shows the consent step, and only the consent digest and expiry are stored. The app itself sends nothing.
- Another Awai app is opened with an explicit intent (`network.awai.intent.action.OPEN_OBJECT`, object type and opaque key, optional flat draft ≤ 4 KiB). Screens of other apps are never embedded. A person is picked through `PICK_PERSON` in 連絡先; when it is not installed, the screen says so.
- Awai UI tokens (`vendor/awai-ui`), everyday Japanese, labelled controls and a live status line.

## Develop and test

```sh
pnpm install
pnpm test                 # component tests on the runtime, reachability of every Action/Function, negative controls
pnpm run typecheck
pnpm run test:osdk        # the repository's OSDK check (../osdk)
pnpm run build:android:vm # Tauri v3 debug APK network.awai.yoro (x86_64, debug signer) for the Awai OS VM
```

`test/vm/walkthrough.mts <apk> <outDir> [other APKs]` walks the main flows on the Awai OS Android 17 Cuttlefish VM on gad. It uses a throwaway user with synthetic data, takes screenshots, then switches back and removes that user. It waits while another worker's user is in front.
