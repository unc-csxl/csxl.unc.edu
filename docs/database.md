# Database Documentation

[Production PostgreSQL 16 cutover and rollback](postgresql16-migration.md)

This project uses PostgreSQL for its data persistence tier.

## Development Concerns

One of the key design goals of database concerns in our development environment is that it is stress-free to completely reset its state back to a working baseline. This means you can delete the entire database directly, and recreate it, or merely just reset its data, in a scripted way.

The default [devcontainer](../.devcontainer/docker-compose.yml) runs only `httpd` and `db`. The database uses the official `postgres:16` image, matching CI. Keep the same `backend/.env` file. No service certificates or OAuth settings are required for local development.

By convention, our development database's environment settings are:

~~~
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_HOST=db
POSTGRES_PORT=5432
POSTGRES_DATABASE=csxl
~~~

### Keeping local PostgreSQL 15 data

The PostgreSQL 16 service uses the new volume `csxl.unc.edu-postgres16`. Docker keeps the old `csxl.unc.edu-postgres` volume. Never attach that volume to PostgreSQL 16 or run `docker compose down -v` to upgrade. For ordinary demo data, rebuild the container and follow the [usual create and reset steps](get_started.md#start-the-dev-container).

To keep custom local data, stop Honcho and other writers. Run the following in a **host terminal** from the repository root while the old database is still running. Use the actual Dev Containers project from `docker compose ls` if its name differs. These commands use the database container's own matching tools.

```sh
project=csxluncedu_devcontainer
csxl_db_exec() { docker compose -p "$project" -f .devcontainer/docker-compose.yml exec -T db "$@"; }
backup=$(mktemp -d)
csxl_db_exec sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DATABASE"' > "$backup/dev.dump"
csxl_db_exec pg_restore --list < "$backup/dev.dump" > /dev/null
```

Rebuild the devcontainer on the new branch. **Skip create and reset** for this path. In the same host terminal, confirm version 16, create a new empty database and restore. Stop if the database already exists.

```sh
csxl_db_exec postgres --version
csxl_db_exec sh -ec 'createdb -U "$POSTGRES_USER" "$POSTGRES_DATABASE" &&
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DATABASE" --single-transaction --no-owner --no-acl' < "$backup/dev.dump"
```

Check your local records before discarding the export. If you already rebuilt, reopening the old checkout under the same Compose project reconnects the old volume. Keep both volumes until you are satisfied. A demo reset overwrites restored data.

### Student staging

The application image and the existing five connection variables stay the same. No production manifests, Hydra services or extra TLS settings are needed. For a new environment choose PostgreSQL 16 in the existing database provisioning workflow. Existing staging databases can upgrade independently. Stop writers, take a logical dump, restore into a fresh database using its owner and verify it before switching the existing host and credentials. Keep the old volume for rollback. A branch update alone does not upgrade a running database.

### Creating a Database

The development script to create the `csxl` database in PostgreSQL is in `backend/script/create_database.py`

To execute the script: `uv run --project backend python -m backend.script.create_database`

### Deleting the Database

In development, when table schema and relationships are changing, you may run into scenarios where foreign key constraints are violated when tables are attempted to be dropped. This is especially true when you are iterating on the design of relationships (column names, etc). The easiest resolution is simply to delete the database in its entirety and recreate it.

The development script to delete the `csxl` database in PostgreSQL is in `backend/script/delete_database.py`

To execute the script: `uv run --project backend python -m backend.script.delete_database`

To create the database, as discussed in the previous section, `uv run --project backend python -m backend.script.create_database`

Finally, complete the steps below to reload development data into the database.

### Resetting the Database's Data

There are two scripts for loading database data: 

#### 1. Reset to Demo Data

When giving a demonstration of a feature and interacting with it, it's often helpful to have ample rows of data pre-loaded into the system to give a real sense from the user's perspective of what working with this feature will feel like in production. This is still synthetic, dummy data that is not truly reflective of production data but it _demos_ more realistically than purely testing data.

As an example, for student organizations, the demo data script will load all active student organizations as of start of Fall 2023. However, the testing data reset (below) will only load a small subset of them for automated testing purposes.

To reset your development environment with demo data: `uv run --project backend python -m backend.script.reset_demo`

#### 2. Reset to Testing Data

When writing integration tests of backend services with the database, we establish a database with minimal data loaded into it for testing purposes. This data is kept minimal because all of this data is deleted and reloaded _for every single integration test_ in our test suite.

We make it possible to load the data from our integration test suite into the development environment for two reasons, first, to let you see what the test data looks like from the running application, and second, so that you can access the test data from the PostgreSQL data viewer, described below, in the event that your tests are behaving in a surprising fashion and need to confirm the data that resides in the database at the start of testing.

To reset your development environment with testing data: `uv run --project backend python -m backend.script.reset_testing`

### Using PostgreSQL Viewer (VSCode Plugin)

* The VSCode PostgreSQL Extension by Chris Kolkman works well for viewing database tables and queries
* Open the Tool from Sidebar
* First time connecting? Add a connection to the database!
    1. From VSCode Command Palette- PostgreSQL: Add Connection 
    2. Add the connection using the environment settings above:
        * Hostname: `db`
        * Username: `postgres`
        * Password: `postgres`
        * Port: `5432`
        * Connection: `Standard`
        * Database: `csxl`
        * Display Name: `db`
* Common uses:
    * Expand a table to see its columns
    * Right click a table to run a query (such as selecting first 1000 rows)