# Contributing to Veritick

For a bug report, include the commit, Node.js version, steps to reproduce,
and expected and actual results. Use simulated data and remove account details.
Follow the [security policy](SECURITY.md) for suspected vulnerabilities.

## Submit a change

1. Fork the repository and create a branch from `master`.
2. Follow the [local setup](README.md#quick-start-local). Keep live trading and
   webhook trading disabled. Use mocked brokers for order tests.
3. Add a regression test for a bug fix. For model changes, document the data
   window and show how you prevented future data from entering training.
4. Run the same checks as CI with Node.js 24.

```sh
npm ci
npm run lint
npm test
npm run build
```

Open a pull request against `master`. Describe the change, checks performed,
and any effect on order execution, risk limits or stored data. For UI changes,
include a screenshot using simulated data. Check the diff for secrets before pushing.

Contributions are distributed under the [MIT License](LICENSE).
