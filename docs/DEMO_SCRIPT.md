# GHOST PAPER judge demonstration

Run `npm run centre-exam:isolated` for the repeatable service integration. For the live demonstration, use an isolated synthetic database and two centre LAN hosts or isolated network segments. Use the same local runtime on each. Set up the centre servers and operator credentials as described in [Architecture](../ARCHITECTURE.md).

1. Sign in as a trustee and schedule one national digital exam with separate release, start and end times. Show 500 participating centres and 25,000 available seats. Show the actual roster, attendance and session counts separately.
2. Import synthetic candidates for at least two seats at both demonstration centres. Try a duplicate roll number and seat 51. Show the rejected rows.
3. Generate and independently verify all 500 paper variants. Show the unrounded IRT spread at each of the three ability points, then freeze the common commitment.
4. Encrypt and distribute the packages. Export each centre’s scoped bundle and stage the matching local host. Load the terminal on registered computers before disconnecting the selected centre’s external uplink. Keep its LAN connected.
5. Attempt early release and show the denial. Collect three different trustee approvals for the frozen commitment. At release, obtain the connected centre’s token from its authenticated API and deliver the disconnected centre’s compact token over the approved alternate channel or a clearly labelled simulation. Report wire bytes including the GP1 framing.
6. Apply each token in its centre operator console. Confirm candidate identity and attendance. At each centre, authenticate two different workstations and check in the assigned candidates. Try an incorrect seat and an early start. Show the denial in each case.
7. Begin after the scheduled start. Save different answers from two terminals, refresh one terminal, then reload the saved answers. Submit while the selected centre’s uplink remains disconnected and retain the local receipt.
8. Restore external connectivity, export a batch from the LAN console and upload it through Centre Operations. Replay the same batch and show idempotency. Submit a changed copy and show conflict handling.
9. Review centrally evaluated results as a trustee and publish. Demonstrate candidate lookup only with the separate result credential. End with the leak investigator and a synthetic mixed-source example.

Record which steps were exercised and whether the disconnect was real or simulated. The prototype requires a supervised centre server clock, independent TTA key custody and an approved alternate release channel. The integration test is not a 25,000-session load test.
