# terraform-lint-module-action

Checks a Terraform or OpenTofu module with `fmt`, `validate` and TFLint, and reports every issue as
an annotation on the pull request.

- One step instead of four: formatting, validation and TFLint in that order, each in its own log
  group, with one pass/fail decision at the end.
- TFLint is a pinned release whose SHA-256 is checked before it runs. Nothing else is downloaded.
- Works with `terraform` or `tofu`, including the wrappers that setup actions install.
- Reports, never rewrites: files are not changed and no comments are posted.
- No runtime dependencies.

## Usage

```yaml
on:
  pull_request:
  push:
    branches: [main]

permissions: {}

jobs:
  lint:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@<full-commit-sha> # v7.0.1
        with:
          persist-credentials: false

      - uses: hashicorp/setup-terraform@<full-commit-sha> # v4.0.1

      - uses: cruxstack/terraform-lint-module-action@<full-commit-sha> # v1.0.0
```

Pin the action to a full commit SHA. Release tags are immutable.

## Inputs

| Name | Default | Description |
|---|---|---|
| `github-token` | `github.token` | Token used to download TFLint plugins from GitHub. |
| `working-directory` | `.` | Module directory, relative to the workspace. |
| `terraform-cli` | `auto` | `auto`, `terraform` or `tofu`. `auto` prefers `terraform`. |
| `fmt-check` | `true` | Check formatting with `fmt`. |
| `fmt-recursive` | `true` | Check formatting in subdirectories too. |
| `validate-check` | `true` | Run `validate`. |
| `validate-init` | `true` | Run `init -backend=false` before `validate`. |
| `tflint-check` | `true` | Run TFLint. |
| `tflint-recursive` | `false` | Run TFLint in every module under the working directory. |
| `tflint-config` | | TFLint config file, relative to the working directory. Defaults to TFLint's own lookup. |
| `fail-severity` | `warning` | Lowest severity that fails the step: `error`, `warning` or `notice`. |

## Outputs

| Name | Description |
|---|---|
| `issue-count` | Number of issues found. |
| `issues` | JSON array of `{check, severity, message, rule, file, line, column, endLine, endColumn}`. |
| `fmt-files` | JSON array of files that need formatting, relative to the workspace. |

## Behaviour

**Formatting.** `fmt -check -diff` reports each changed block as an error on the lines that would
change. Fix them with `terraform fmt -recursive`.

**Validation.** `init -backend=false` installs providers and modules, then `validate -json` reports
errors and warnings, deprecations included. Warnings from modules that `init` downloaded are reported
as notices, since only their authors can fix them.

**TFLint.** Version 0.66.0 for Linux x64, Linux arm64 and macOS arm64, downloaded into the job's
temporary directory, never a cache shared with other jobs. `tflint --init` installs the plugins your
`.tflint.hcl` declares; without one, TFLint's bundled Terraform ruleset runs with its recommended
preset.

**Failure.** Outputs are always set. The step fails when any issue reaches `fail-severity`;
formatting and init problems are always errors.

**Environment.** Action inputs, including the token, and the runner's `ACTIONS_*` tokens are
removed from the environment of `terraform`, `tofu`, providers and TFLint. Only `tflint --init`
receives the token, as `GITHUB_TOKEN`.

## Permissions

`contents: read`.

## Development

```sh
npm ci
npm test           # builds, then runs all tests offline; terraform or tofu on PATH enables the CLI tests
npm run coverage   # tests with coverage thresholds
```

Commit `dist/` together with source changes; CI fails when it is stale.

## License

Apache-2.0. See [LICENSE](LICENSE).

## Acknowledgements

Thanks to [reviewdog/action-tflint](https://github.com/reviewdog/action-tflint) and
[reviewdog/action-terraform-validate](https://github.com/reviewdog/action-terraform-validate), which
inspired this action.
