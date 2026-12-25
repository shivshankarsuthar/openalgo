# This fork's custom branch

This is a personal copy of OpenAlgo. It takes every official release and keeps
its own changes on top.

| Branch or remote | What it is |
|---|---|
| `custom` | What runs: the official code plus our changes. Work here. |
| `main` | The official code as it was when the fork was made. Not used day to day. |
| `upstream` | The official repository. Fetch only; pushing to it is switched off. |
| `origin` | This fork. |

## Taking a new official release

On the development machine:

```bash
bash custom/update-from-official.sh
```

It merges the official `main` into `custom`, rebuilds the frontend if our
changes touch it, and pushes `custom` to the fork. Then run the official updater
on the machine that runs OpenAlgo (`install/update.sh` or `install\update.bat`).

If it stops on a conflict, the official code changed the same lines we did.
Edit each listed file to keep both changes, `git add` it, run
`git commit --no-edit`, and run the script again.

## Keeping merges easy

- Put new logic in new files, and change official files only with small calls
  into them.
- Take every release rather than letting them pile up.
- Keep tests for our changes: after a merge they show whether an official change
  broke one.
- If an official release ships its own version of something we built, drop ours.
