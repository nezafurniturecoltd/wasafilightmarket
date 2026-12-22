-- Apply this migration to an existing WasaFi Light Market database.
ALTER TABLE seller_profiles
  ADD COLUMN IF NOT EXISTS nickname VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS location VARCHAR(150) NULL,
  ADD COLUMN IF NOT EXISTS bio TEXT NULL;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS location VARCHAR(150) NULL,
  MODIFY COLUMN status ENUM(
    'pending_approval', 'available', 'rejected', 'sold', 'suspended', 'reported'
  ) NOT NULL DEFAULT 'pending_approval';

CREATE TABLE IF NOT EXISTS product_inquiries (
  id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  buyer_id CHAR(36) NOT NULL,
  message VARCHAR(2000) NOT NULL,
  status ENUM('pending', 'contacted', 'closed') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_inquiries_product_status (product_id, status, created_at),
  KEY idx_inquiries_buyer (buyer_id, created_at),
  CONSTRAINT fk_inquiries_product FOREIGN KEY (product_id)
    REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_inquiries_buyer FOREIGN KEY (buyer_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS member_reviews (
  id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  reviewer_id CHAR(36) NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_member_review_author (member_id, reviewer_id),
  KEY idx_member_reviews_member_created (member_id, created_at),
  CONSTRAINT fk_member_reviews_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_member_reviews_reviewer FOREIGN KEY (reviewer_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_transactions (
  id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  counterparty_id CHAR(36) NULL,
  direction ENUM('purchase', 'sale') NOT NULL,
  counterparty_name VARCHAR(150) NOT NULL,
  counterparty_contact VARCHAR(100) NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'RWF',
  purchase_transaction_id CHAR(36) NULL,
  note VARCHAR(1000) NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_transaction_resold_purchase (purchase_transaction_id),
  KEY idx_company_transactions_member_direction (member_id, direction, occurred_at),
  KEY idx_company_transactions_product (product_id),
  CONSTRAINT fk_company_transactions_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_company_transactions_product FOREIGN KEY (product_id)
    REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_company_transactions_counterparty FOREIGN KEY (counterparty_id)
    REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_company_transactions_purchase FOREIGN KEY (purchase_transaction_id)
    REFERENCES company_transactions(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE company_transactions
  ADD COLUMN IF NOT EXISTS item_description VARCHAR(500) NULL AFTER product_id;

CREATE TABLE IF NOT EXISTS business_expenses (
  id CHAR(36) NOT NULL,
  member_id CHAR(36) NULL,
  description VARCHAR(500) NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'RWF',
  expense_date DATE NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_business_expenses_date (expense_date),
  KEY idx_business_expenses_member (member_id, expense_date),
  CONSTRAINT fk_business_expenses_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
