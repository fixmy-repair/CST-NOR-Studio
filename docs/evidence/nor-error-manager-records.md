# NOR Error Manager records and UART correlation

NOR Studio models 64 Error Manager slots. Each slot occupies 32 bytes in the reconstructed NVS layout. The parser reads the event code and context, and the field catalog identifies the RTC, power state, wake cause, PSQ step, device power, temperatures, and storage tail. Use the selected physical copy and slot number to find the corresponding virtual offset. [Browser parser](../../web/src/lib/nor.ts), [published field catalog](../../web/src/generated/fields.json).

The UART read index is relative to the EMC log cursor. A UART lookup can carry an event code and a valid PSQ step into Research. Establishing a physical-slot match requires comparing the complete recorded context with a NOR copy. The UART indexed reply supplies 24 bytes of decoded fields, and NOR contains an additional eight-byte tail. [UART record parser](../../web/src/lib/uart-error-record.ts).

Shared code and PSQ values can identify relevant observations and repair reports. Their interpretation depends on the console case, firmware version, and test conditions. [Research repair search](https://cst-nor-studio.newmecha.workers.dev/?scope=repairs&q=80871055&psq=204A#research).
