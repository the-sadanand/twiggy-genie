# Publish the source repository

The GitHub connector available in this build session can read and commit files to an existing repository, but it does not expose repository creation. Create the empty public repository using GitHub CLI:

```bash
gh auth login
gh repo create the-sadanand/twiggy-genie --public --source=. --remote=origin --push
```

Before pushing, review `git status` and confirm the challenge rules allow redistribution of the dataset. The source and normalized dataset payloads are ignored by `.gitignore` because the supplied ZIP did not include a license. Keep the dataset locally, seed the hosted database from your local copy, and do not publish the dataset unless its terms explicitly allow it.
