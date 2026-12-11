#!/usr/bin/env bash
#
# Rebuilds the local database from scratch and seeds it.
#
#   pnpm supabase:local                 # the default development dataset
#   pnpm supabase:local --tutorials     # the tutorial filming dataset, stage 1
#   pnpm supabase:local --tutorials=5   # ... at the state just before video 5
#
# pnpm appends the arguments to this script. See scripts/seed/README.md.

set -euo pipefail

seed_args=()
for arg in "$@"; do
  case "$arg" in
    # pnpm 10 passes a bare `--` through to the script.
    --) ;;
    --tutorials) seed_args=(--dataset=tutorials --stage=1) ;;
    --tutorials=*)
      stage="${arg#--tutorials=}"
      if [[ ! "$stage" =~ ^[1-9]$ ]]; then
        echo "Unknown tutorial stage \"$stage\". Supported: 1, 2, 3, 4, 5, 6, 7, 8, 9" >&2
        exit 1
      fi
      seed_args=(--dataset=tutorials "--stage=$stage")
      ;;
    *)
      echo "Unknown argument \"$arg\". Supported: --tutorials, --tutorials=<1-9>" >&2
      exit 1
      ;;
  esac
done

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

echo "Starting local Supabase services..."
pnpm exec supabase start

echo "Rebuilding the local database and applying all migrations..."
pnpm exec supabase db reset --local

echo "Loading mock memberships, events, users, and related records..."
pnpm seed ${seed_args[@]+"${seed_args[@]}"}

echo "Local Supabase is ready."
