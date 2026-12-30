-- MySQL only: create the database and an application user.
-- Tables are created and upgraded automatically by the migrations in
-- server/migrations.js (on `npm start` or `npm run db:migrate`).
CREATE DATABASE IF NOT EXISTS sublimatique CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- CREATE USER 'sublimatique_app'@'localhost' IDENTIFIED BY 'change-me';
-- The app user needs DDL rights so migrations can run:
-- GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON sublimatique.* TO 'sublimatique_app'@'localhost';
