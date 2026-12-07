-- 0001: Núcleo multiorganización.
-- Usuarios, organizaciones, grupos y pertenencias.
-- Decisiones aplicadas (ver docs/decisiones-funcionales.md):
--   A1: un trabajador puede pertenecer a varios grupos.
--   A2: varios administradores por grupo y administradores de organización.
--   A4: quien deja un grupo no se borra; se marca la fecha de salida.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext NOT NULL UNIQUE,
  display_name  text   NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_memberships (
  organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('org_admin', 'member')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX organization_memberships_user_idx ON organization_memberships (user_id);

CREATE TABLE groups (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Permite que group_memberships exija que grupo y organización coincidan.
  UNIQUE (id, organization_id)
);
CREATE INDEX groups_organization_idx ON groups (organization_id);

-- access_mode: modalidades de la sección 3 de la especificación.
--   read_only -> solo consulta el calendario.
--   requests  -> además puede hacer solicitudes.
CREATE TABLE group_memberships (
  group_id         uuid NOT NULL,
  organization_id  uuid NOT NULL,
  user_id          uuid NOT NULL,
  role             text NOT NULL CHECK (role IN ('admin', 'worker')),
  access_mode      text NOT NULL DEFAULT 'requests' CHECK (access_mode IN ('read_only', 'requests')),
  joined_at        timestamptz NOT NULL DEFAULT now(),
  left_at          timestamptz,
  PRIMARY KEY (group_id, user_id),
  CHECK (left_at IS NULL OR left_at >= joined_at),
  -- El grupo debe pertenecer a la organización indicada...
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  -- ...y la persona debe ser miembro de esa organización.
  FOREIGN KEY (organization_id, user_id) REFERENCES organization_memberships (organization_id, user_id) ON DELETE CASCADE
);
CREATE INDEX group_memberships_user_idx ON group_memberships (user_id);
CREATE INDEX group_memberships_org_idx ON group_memberships (organization_id);
