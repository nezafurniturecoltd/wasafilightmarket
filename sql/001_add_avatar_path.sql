-- Additive change only: adds the profile picture column the profile page needs.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path VARCHAR(500) NULL AFTER phone_public;
