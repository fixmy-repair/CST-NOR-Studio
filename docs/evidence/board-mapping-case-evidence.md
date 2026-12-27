# Board mappings and case evidence

The public component catalog records each design reference, its motherboard revision, the reviewed signal or net, and any diagnostic associations with their scope. For example, the EDM-010 IC4001 mapping links five diagnostic words or ranges as candidate firmware-to-pin associations. [Published board mapping catalog](../../web/src/generated/public-board-mappings.json).

From a component, open **Cases and repairs** and select a diagnostic. The case search uses the recorded motherboard revision and exact code or selected code range. Public records retain the reported board, evidence classification, and any Markdown citation. Confirmed reference repairs and community reports appear in their respective lists. [Search published case evidence for EDM-010 and 80870001](https://cst-nor-studio.newmecha.workers.dev/?scope=evidence&board=EDM-010&q=80870001#research).

Use the reported symptoms, measurements, and validation conditions to evaluate a repair on its own console. An association in the design map establishes the scope of the search. Physical fault conclusions need evidence from the affected board.
