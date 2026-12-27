# Flash controller repair reports

These are two separate console cases from the repair archive. Both involve diagnostics in the `808710xx` flash controller ScCmd response family.

## 80871055 reball report

The prior report recorded error `80871055` and attributed restored operation to reballing the SSD controller. The board revision, firmware version, full raw record, and validation procedure and duration are unknown. The result is a reported recovery.

## 80871060 replacement report

An SSD controller replacement was reported after error `80871060`. The reported error afterward was `80810001`, and the console remained unrepaired. The board revision, raw log, and PSQ sequence are unknown.

## Read the records together

The ScCmd family describes a category of recorded responses. Start from the exact recorded code, board and firmware when available, then compare each attempt and its validation. A later diagnostic code can reflect a different point in the same case, while the repair result depends on the test.

In the case archive, **Record validation** links a repeat test to the repair it tested. Record the observed result and the conditions, such as the number of cold starts and the duration of the test. The original repair and subsequent tests keep their own results. Reviewed publication can include the validation and its test conditions beside the repair in the public case timeline.

[Find flash controller repair reports in NOR Studio](https://cst-nor-studio.newmecha.workers.dev/?scope=repairs&q=80871055#research)
