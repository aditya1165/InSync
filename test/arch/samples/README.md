# Deliberately bad import samples (plan §6, WP0)

Each folder is a tiny tree that breaks one design §3 dependency rule. test/arch/dependencies.test.ts runs
dependency-cruiser with the project's rules on each one (with the folder as the base directory) and expects
the named rule to fire. `allowed/` holds every edge the design allows and must pass. These files are
excluded from typecheck, lint and the project's own dependency run.
