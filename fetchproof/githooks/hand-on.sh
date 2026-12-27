# fetchproof: hand a hook on to what git would have run without the kit (ADR-0112).
# Sourced by every hook in this folder; not a hook itself - git runs only hook names.
#
# git runs hooks from ONE folder, and the kit's install made it this one. Before that, git ran
# the folder core.hooksPath held - recorded by the install as fetchproof.previousHooksPath -
# or, with none, the repository's own hooks. hand_on runs that hook, with the same arguments
# and stdin, and returns 0 when there is none. The commit gate's own call also says so when the
# recorded folder is not there (ADR-0225).
#
# --git-common-dir, not --git-path hooks: with core.hooksPath set, the latter names this
# folder, and the hook would call itself.

# And what these hooks start by name is looked for in the folders PATH names in full, as the kit looks (ADR-0309,
# lib/programs.mjs): git runs a hook from the top level of the repository, so by a `.`, an empty or a relative entry `node` or
# `sed` could be a file somebody committed there. The hook handed on to gets PATH as git gave it.
_given_path=${_given_path-${PATH-}}
_rest="$_given_path:" _full=
while [ -n "$_rest" ]; do
  case "$_rest" in /*) _full="${_full:+$_full:}${_rest%%:*}" ;; esac
  _rest="${_rest#*:}"
done
PATH="${_full:-/usr/bin:/bin}"

hand_on() {
  _name=$1
  shift
  _here=$(cd "$(dirname "$0")" && pwd -P)
  _to=$(git config --global --type=path --get fetchproof.previousHooksPath 2>/dev/null)
  if [ -z "$_to" ]; then
    _dir=$(git rev-parse --git-common-dir 2>/dev/null) || exit 0
    _to="$_dir/hooks"
  elif [ "$_name" = pre-commit ] && [ ! -d "$_to" ]; then
    # A recorded folder that is not there runs nothing, and nothing said so: an operator who
    # mistyped it, or removed it, took the old hooks to be running (independent audit 2026-11-04,
    # FP-086 (H-4)). Said by the commit gate's hand-on alone, once a commit - a commit runs a
    # dozen of the hooks that share this file - and for an absolute folder alone: a relative one
    # names a folder in each repository, and one without it runs nothing, as git would. A folder
    # that is there and lacks this hook stays as quiet as git is about a hook it does not find.
    case "$_to" in
      /*|[A-Za-z]:*) printf 'research gate: fetchproof.previousHooksPath names %s, which is not a folder - the hooks the install replaced do not run. Correct it, or if they are gone for good: git config --global --unset fetchproof.previousHooksPath\n' "$_to" >&2 ;;
    esac
  fi
  _hook="$_to/$_name"
  [ -f "$_hook" ] && [ -x "$_hook" ] || exit 0
  # A folder that IS this one has nothing further to hand on to.
  [ "$(cd "$_to" 2>/dev/null && pwd -P)" = "$_here" ] && exit 0
  PATH="${_given_path:-$PATH}"
  exec "$_hook" "$@"
}
