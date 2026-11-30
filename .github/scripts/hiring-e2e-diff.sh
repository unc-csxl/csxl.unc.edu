#!/usr/bin/env bash
# A zero exit status means the entire PR diff misses the hiring paths.
# Check both paths of a rename so moving a file out of hiring also runs the journeys.

paths=(
  # Hiring, applications, course membership and the term's database schema.
  backend/{api,entities,models,services}/academics
  backend/{api,models,services}/application.py
  backend/entities/{application_entity,section_application_table}.py
  backend/models/{comp_227,section_preference}.py
  backend/entities/office_hours/course_site_entity.py backend/models/office_hours/'course_site*.py'
  backend/migrations alembic.ini

  # Sign-in, profiles, permissions, the welcome page and the shared API runtime.
  backend/{database,env,main}.py backend/{api,entities,models,services}/__init__.py
  backend/api/{article,authentication,profile,static_files,user}.py backend/models/articles
  backend/services/{article,exceptions,github,permission,role,user}.py
  backend/entities/{entity_base,permission_entity,role_entity,user_entity,user_role_table}.py
  backend/models/{pagination,permission,role,role_details,roster_role,public_user,unregistered_user,user,user_details}.py

  # Screens in the journeys, shared controls, routing and styles.
  frontend/src/app/{applications,gate,hiring,home,navigation,profile,shared,welcome}
  frontend/src/app/'*.ts' frontend/src/app/'app.component.*' frontend/src/app/academics/'*.ts'
  frontend/src/app/academics/academics-admin/term
  frontend/src/app/my-courses/{'*.ts',my-courses-page,widgets/course-card}
  frontend/src/{index.html,main.ts,styles}

  # Journeys, guide definitions, fixtures, dependencies and build configuration.
  frontend/e2e/'hiring*.mjs' backend/test/{hiring_stories,hiring_api_test.py,services/academics/hiring}
  backend/{pyproject.toml,uv.lock} .python-version package.json pnpm-lock.yaml
  frontend/{angular.json,package.json,pnpm-lock.yaml,'tsconfig*.json',.postcssrc.json}
  .github/workflows/ci.yml .github/scripts/hiring-e2e-diff.sh
)

git --glob-pathspecs diff --quiet --no-renames "${1:?missing PR base SHA}...${2:?missing PR head SHA}" -- "${paths[@]}"
