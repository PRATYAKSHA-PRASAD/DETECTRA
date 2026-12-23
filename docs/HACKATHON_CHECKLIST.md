# Night Shift submission checklist

[Event](https://www.wemakedevs.org/hackathons/nightshift) · [Rules](https://www.wemakedevs.org/hackathons/nightshift/rules) · Deadline 23 December 2026, 11:59 PM IST

## Evidence available

- [x] [Public main revision](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/10b2ac8bb87a57addb2cd54b1634fc4735bc26a3), [MIT license](../LICENSE) and [architecture](../ARCHITECTURE.md).
- [x] [Tool disclosure](../README.md#sonarqube-cloud-and-development) covers Tirion as primary implementer, assistance and synthetic narration.
- [x] [Omega handoff and SQLite recovery](OPERATIONS.md) with [timestamped events](night-01/timeline.csv).
- [x] [Six hours of recorded active Docker work](night-01/run-summary.txt), [original hashes](night-01/original-sha256.txt) and [morning brief with regression tests](night-01/README.md).
- [x] [Separate live Docker interruption](demo-01/README.md) with one recovery and 37 unique completions.
- [x] [Bounded repair proposal](night-01/proposal.json) and [nine isolated observations](night-01/validation.json).
- [x] [Passing SonarCloud analysis for 10b2ac8](https://sonarcloud.io/api/qualitygates/project_status?analysisId=364ce169-7d67-4bf4-8efb-08b3aa1b2d3f) with security A on new code.
- [x] Local demo under three minutes shows Tirion, the agent handoff, a live interruption, restart and duplicate count.

## Still to confirm

- [ ] Confirm each member registered, team size and exclusivity, project creation dates, authorized code and absence of human intervention during the overnight run. Timestamps alone cannot attest to these.
- [ ] Complete final history and privacy review, including the public video and any shared development evidence.
- [ ] Publish the final documentation and a working video link. Check everything signed out.
- [ ] Confirm the final main revision matches a passing SonarCloud analysis and rerun [Gatekeeper](REVIEW.md).
- [ ] Complete participant feedback, submit by the deadline and retain the confirmation.
