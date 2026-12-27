# Comparing console cases

[Compare the EDM-010 single-beep case with the EDM-033 blue-light case](https://cst-nor-studio.newmecha.workers.dev/?compare=c0adc9e4-aebf-402c-8940-cf0908e8092c&with=617b4d36-34e3-4c3a-9716-71d3b41ac240&match=code#research). Both cases recorded `80810001`. The source records show different PSQ steps, `2039` for EDM-010 and `217F` for EDM-033. The symptoms and PSQ steps give each code its context. Both diagnoses remain open.

In Compare, choose **Code and PSQ step** to require both values on a single record in each case. Choose **Error code** or **PSQ step** to compare that field independently. For each match, the workspace prefers a current record, then a UART or EMC record, then the most recent entry. When only superseded evidence matches, its label and timeline link remain visible.

Follow a record’s title to open it in the case timeline. **GitHub evidence** opens the source cited by that record. **Comparison permalink** keeps the two case selections and the match type when shared.

- [EDM-010 single beep and no LED](80810001-edm010.md)
- [EDM-033 intermittent two-second blue light](80810001-edm033.md)
