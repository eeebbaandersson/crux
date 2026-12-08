-- Users --
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(255) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sessions --
CREATE TABLE IF NOT EXISTS sessions (
    id SERIAL PRIMARY KEY,
    user_id INT NULL,
    gym VARCHAR(100) NOT NULL,
    climb_date DATE NOT NULL,
    current_status VARCHAR(50) DEFAULT 'Active' NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Bouldering problems --
CREATE TABLE IF NOT EXISTS problems (
    id SERIAL PRIMARY KEY,
    session_id INT NULL,
    style VARCHAR(50) NOT NULL,
    grade VARCHAR(20) NOT NULL,
    tries INT DEFAULT 1 NOT NULL,
    current_status VARCHAR(50) DEFAULT 'Send' NOT NULL,
    notes TEXT NULL,
    image_url VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);


ALTER TABLE problems
ADD COLUMN IF NOT EXISTS image_url VARCHAR(500) NULL;


INSERT INTO users (username, email, password_hash)
SELECT 'testuser', 'test@example.com', 'hashed_secret_123'
WHERE NOT EXISTS (
    SELECT 1 FROM users WHERE username = 'testuser' OR email = 'test@example.com'
);

INSERT INTO sessions (user_id, gym, climb_date, current_status)
SELECT u.id, 'Klättercentret', CURRENT_DATE, 'Active'
FROM users u
WHERE u.username = 'testuser'
  AND NOT EXISTS (
      SELECT 1
      FROM sessions s
      WHERE s.user_id = u.id
        AND s.gym = 'Klättercentret'
        AND s.climb_date = CURRENT_DATE
  );

INSERT INTO problems (session_id, style, grade, tries, current_status, notes)
SELECT s.id, 'Slab', '6B', 3, 'Send', 'Tricky start, but with an easy finish.'
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE u.username = 'testuser'
  AND s.gym = 'Klättercentret'
  AND s.climb_date = CURRENT_DATE
  AND NOT EXISTS (
      SELECT 1
      FROM problems p
      WHERE p.session_id = s.id
        AND p.style = 'Slab'
        AND p.grade = '6B'
  );