-- Least-privilege runtime role (DML + Sequence USAGE only; ZERO DDL / TRIGGER privileges)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'craftique_app') THEN
        CREATE ROLE craftique_app LOGIN PASSWORD 'craftique_app_dev_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END
$$;

-- Create dedicated integration test database owned by craftique_migrator
SELECT 'CREATE DATABASE craftique_test OWNER craftique_migrator'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'craftique_test')\gexec

-- Harden dev database: craftique
\connect craftique
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM craftique_app;
GRANT CONNECT ON DATABASE craftique TO craftique_app;
GRANT USAGE ON SCHEMA public TO craftique_app;
ALTER DEFAULT PRIVILEGES FOR ROLE craftique_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO craftique_app;
ALTER DEFAULT PRIVILEGES FOR ROLE craftique_migrator IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO craftique_app;

-- Harden test database: craftique_test
\connect craftique_test
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM craftique_app;
GRANT CONNECT ON DATABASE craftique_test TO craftique_app;
GRANT USAGE ON SCHEMA public TO craftique_app;
ALTER DEFAULT PRIVILEGES FOR ROLE craftique_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO craftique_app;
ALTER DEFAULT PRIVILEGES FOR ROLE craftique_migrator IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO craftique_app;