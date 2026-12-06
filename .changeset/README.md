# Changesets

Every pull request adds a changeset, so every merged change is logged:

```sh
npx changeset
```

Pick `patch` for fixes, docs and demo changes and `minor` for new features. While the version is 0.x, breaking changes are also `minor`, with a summary that starts with `**Breaking:**`. Keep `major` for a big, deliberate step. Write the summary as one line for the changelog.

Releasing is described in [RELEASING.md](../RELEASING.md).
