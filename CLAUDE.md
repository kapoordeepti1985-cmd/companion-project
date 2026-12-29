# Rules for changing this project

- `provider-pricing` is the live branch: a push there goes live at https://mera-saathi.com by itself. Never push work there directly.
- Work on another branch, run the tests (README, "Tests"), and push that branch. GitHub tests it (`.github/workflows/test-and-release.yml`).
- When GitHub's run is green, show the owner the change (screenshots for anything visible) and wait for their yes. Only then bring it onto `provider-pricing` and push.
- Never skip or weaken a test to get a green run. Never commit secrets: this repository is public.
- Two versions of a service run side by side during an update, so database changes must work with the previous version too.
