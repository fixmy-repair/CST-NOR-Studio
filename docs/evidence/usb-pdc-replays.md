# USB-PDC status replay evidence

NOR Studio separates the Samsung USB-PDC `04.000032` controller image from the EMC `1.26.0` and `1.28.1` images used in the bridge replays. The Research view shows the controller fingerprint and links to the EMC images used for each applicable test.

| Replay | Recorded result | Scope |
| --- | --- | --- |
| Controller status and conditional EMC report | `808CD190` was emitted in a conditional EMC replay. | 48 device-prefix cases and 8 synthetic EMC bridge cases. |
| Callback completion and message construction | The selected device callback completed and the private buffer construction was checked. | 58 device cases. Transmission on the USB-C wire remains unverified. |
| Transmit wait and EMC status reports | `808C3A90` was emitted in a synthetic EMC bridge case. | 32 device cases and 16 synthetic EMC bridge cases. Automatic interrupt delivery and the hardware time unit remain unverified. |

These are offline replay results. The installed controller and EMC pairing, the electrical cause of either report, and the effect on physical USB-C traffic require separate bench evidence.

[Open the USB-PDC replay records in NOR Studio](https://cst-nor-studio.newmecha.workers.dev/?scope=replay&q=USB-PDC#research)
