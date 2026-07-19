# Examples

Two hand-written pages to try the linter against:

- `clean.html` — a page whose hints are all well-formed. It should lint with no
  findings and a perfect score.
- `messy.html` — a page deliberately riddled with hint problems. Nearly every
  rule fires at least once.

## Run the linter against them

From the repository root:

```sh
# The clean page — exits 0 with a 100/100 score.
node bin/resource-hint-lint examples/clean.html

# The messy page — prints a grouped report and exits 1 (errors present).
node bin/resource-hint-lint examples/messy.html

# Both at once, as JSON, for CI pipelines.
node bin/resource-hint-lint "examples/**/*.html" --json
```

Try tightening a threshold to see a warning turn into a different count:

```sh
node bin/resource-hint-lint examples/messy.html --max-preconnect 3
```
