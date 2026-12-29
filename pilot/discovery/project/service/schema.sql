CREATE TABLE tickets (id INTEGER PRIMARY KEY, status TEXT NOT NULL);
CREATE TABLE audit (ticket INTEGER REFERENCES tickets(id), action TEXT NOT NULL);
CREATE TABLE alarms (id INTEGER PRIMARY KEY, title TEXT NOT NULL, internal_note TEXT);
CREATE TABLE preferences (user_id INTEGER PRIMARY KEY, layout TEXT);
