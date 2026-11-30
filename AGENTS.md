# Working in CSXL

CSXL is UNC Computer Science's Experience Labs web app. Run commands from the repository root. Use the devcontainer with PostgreSQL, the locked uv environment under `backend/`, and pnpm for both the root tooling and `frontend/`. Start the local stack with `uv run --project backend honcho start` and open the proxy at `http://localhost:1560`. [Development setup](docs/get_started.md)

## Working in a feature

- Follow a request from its FastAPI router in `backend/api/` through the service in `backend/services/`. Reuse the injected database session, Pydantic models in `backend/models/` and SQLAlchemy entities in `backend/entities/`. Register new entities in the package imports so SQLAlchemy and Alembic see their metadata. Document public endpoints and service methods. Paginate collections expected to exceed roughly 30 items. [Contributor checklist](CONTRIBUTING.md)
- Require the appropriate authentication dependency on private routes. Check ownership or the relevant resource relationship in the backend and enforce administrative grants with `PermissionService`. Apply those checks to exports and batch operations too. Test both permitted and denied callers. Document new action/resource pairs in the PR. [Authorization conventions](docs/auth.md)
- Put schema changes in `backend/migrations/versions/`. Review the Alembic revision against the prior head and exercise it with existing records in a disposable local PostgreSQL database. Use synthetic fixtures for tests and guides. Keep credentials, database exports and generated guide PDFs out of commits. [Database setup](docs/database.md)
- Keep Angular components, routing, models and HTTP services together under `frontend/src/app/<feature>/`. Follow the surrounding feature module, use signals for reactive view state and `@if`/`@for` in templates. Use the shared Material theme, typography and responsive layouts. [Frontend review checklist](CONTRIBUTING.md)
- Work on a feature branch. Use Conventional Commit subjects and describe verification and any new permissions in the PR. For substantial features, follow the project's design, backend and frontend review process. [Branch and review practices](docs/branches.md)

## Type annotations

- Annotate parameters and return values on new or edited Python functions, including FastAPI routes, service methods, constructors, test helpers, fixtures and migrations. Use `-> None` for procedures, `Iterator[T]` for yielding fixtures and normal inference for `self`, `cls` and obvious local variables.
- Reuse the project's Pydantic models for requests and responses and SQLAlchemy's `Mapped[T]` for entity attributes. For dictionaries with known keys, use a typed model or `TypedDict`. Parameterize collections and represent nullable values and omitted fields accurately. Narrow dynamic input at the boundary.
- Match each FastAPI return annotation to the actual response, including role-specific projections, historical payloads and streaming downloads. FastAPI uses these annotations for validation, serialization and OpenAPI. Verify changes through the HTTP route.
- In Angular, type HTTP payloads and public service contracts with the feature's interfaces and `Observable<T>` or `Promise<T>`. Keep strict TypeScript and Angular template checks enabled. Let TypeScript infer locals and callbacks where it knows their types. Use `unknown` and narrow values received from untyped sources.

## Checking a change

Replace the example Python path with the files you changed, including new files.

```sh
uv sync --project backend --locked --group dev
pnpm dlx pyright@1.1.414 --pythonpath backend/.venv/bin/python backend/api/academics/hiring_offers.py
uv run --project backend ruff check --select ANN backend/api/academics/hiring_offers.py
uv run --project backend ruff format --check backend
```

Pyright and the devcontainer's Pylance extension share [the Python diagnostics](pyrightconfig.json). Ruff's `ANN` rules also catch missing return annotations. Fix diagnostics introduced by your change.

Run `uv run --project backend pytest backend/test` against local PostgreSQL, or pass the path of the affected suite. Service tests mirror the package structure under `backend/test/services/`. Cover new service methods and exercise the HTTP boundary when changing permissions or response shapes. [Service test fixtures](backend/test/services/conftest.py)

```sh
pnpm --dir frontend exec tsc --noEmit -p tsconfig.app.json
pnpm --dir frontend run lint
pnpm --dir frontend exec ng build --configuration production
```

The Angular build also checks template bindings. CI runs formatting, lint, builds and tests. Run the changed-file Python type and annotation checks locally before handing off a change. [CI workflow](.github/workflows/ci.yml)

The hiring Playwright stories are Node ES modules outside the Angular TypeScript project. Exercise them with `uv run --project backend python -m backend.test.hiring_stories.run --no-pdfs`. Generate walkthrough PDFs locally when requested. For ad hoc browser checks, the repository also includes a localhost screenshot skill. [Hiring stories](docs/spring-2027-hiring.md#run-the-stories-locally) · [Local screenshot workflow](.github/skills/playwright-localhost-screenshots/SKILL.md)
