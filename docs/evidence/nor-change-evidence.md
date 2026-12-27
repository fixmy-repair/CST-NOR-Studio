# NOR change evidence

A NOR change manifest records the two image fingerprints, their file lengths, and each contiguous changed range as a zero-based offset and byte length. The browser computes the ranges from the two verified files. The change count covers all changed bytes, including any added or removed tail.

A case can link the modified image to its original and retain the offset-only manifest in the signed-in archive. This lets another device review the recorded ranges using the manifest alone. For hardware verification, record the board, intervention, and boot or functional test result in a separate case observation. Link that observation to the change record so readers can trace what was tested.

In the case timeline, **Inspect change ranges** shows changed physical offsets. When the browser recognizes the PS5 layout in both images, the manifest records that layout and the inspector links overlapping offsets to the current field catalog. It shows the physical A or B copy and lists changed bank-selector bytes separately. For older 2 MiB manifests, **Compare with the PS5 NVS reference layout** applies the layout as a reference. The field’s catalog classification describes the interpretation behind its label.

Select a field in the NOR Editor’s **Field explorer** or in an archived change range to look it up by virtual offset and name. In the public Research view, **Field permalink** shares that definition. **Catalog revision** opens the exact GitHub commit when the release receipt matches the app’s field catalog. Reviewed topics also link to the corresponding evidence note, such as [HDMI configuration](hdmi-profile.md) or [NOR Error Manager records](nor-error-manager-records.md).
