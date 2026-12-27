# NOR change evidence

A NOR change manifest records the two image fingerprints, their file lengths, and each contiguous changed range as a zero-based offset and byte length. The browser computes the ranges from the two verified files. The change count covers all changed bytes, including any added or removed tail.

A case can link the modified image to its original and retain the offset-only manifest in the signed-in archive. This lets another device review the recorded ranges using the manifest alone. For hardware verification, record the board, intervention, and boot or functional test result in a separate case observation. Link that observation to the change record so readers can trace what was tested.
