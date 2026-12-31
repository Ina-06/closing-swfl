# Putting it in the Chrome Web Store

`npm run package` in this folder makes `swfl-post-dvic-<version>.zip`. Upload that.
Every upload needs a higher `version` in `manifest.json`.

| Field | What to put |
|---|---|
| Visibility | Unlisted: only people with the link can add it |
| Category | Workflow and planning |
| Language | English (United States) |
| Privacy policy | https://www.swfl.app/privacy/dvic |

**Description**

> For the SWFL station's own dispatch laptop. When the closer saves a van, it looks up that van's Post DVIC in Cortex, in a tab of its own, and tells the SWFL Closing app whether it is done. It only reads. You need a code from the station's dispatcher to connect it.

**Single purpose**

> Tells the station's closing app whether each returning van's Post DVIC inspection is done, and copies that inspection's photos to it.

**Why each permission**

| Permission | Reason |
|---|---|
| `storage` | Keeps the laptop's connection to the closing app, and whether it is working |
| `alarms` | Checks twice a minute whether a van is waiting to be looked up |
| `power` | Stops the laptop going to sleep while drivers are still out |
| `scripting` | Reads the van's inspections from the Cortex page in the extension's own tab |
| `logistics.amazon.com` | Where the inspections are. The only site it reads |
| `www.swfl.app` | The station's closing app, which it answers to |

**Remote code:** no.

**Data it uses:** personally identifiable information (the inspector's name) and website content (the inspection and its photos). Tick all three statements: not sold, not used for anything else, not used for credit.
