CREATE TABLE IF NOT EXISTS business_expense_comments (
  id CHAR(36) NOT NULL,
  expense_id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  comment VARCHAR(2000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_expense_comments_expense_created (expense_id, created_at),
  KEY idx_expense_comments_member_created (member_id, created_at),
  CONSTRAINT fk_expense_comments_expense FOREIGN KEY (expense_id)
    REFERENCES business_expenses(id) ON DELETE CASCADE,
  CONSTRAINT fk_expense_comments_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS business_expense_ideas (
  id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  idea VARCHAR(2000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_expense_ideas_created (created_at),
  KEY idx_expense_ideas_member_created (member_id, created_at),
  CONSTRAINT fk_expense_ideas_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS commission_fees (
  id CHAR(36) NOT NULL,
  sale_transaction_id CHAR(36) NOT NULL,
  commissioner_id CHAR(36) NOT NULL,
  sale_amount DECIMAL(15,2) NOT NULL,
  fee_amount DECIMAL(15,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'RWF',
  status ENUM('due','submitted','approved','rejected') NOT NULL DEFAULT 'due',
  payment_reference VARCHAR(255) NULL,
  admin_note VARCHAR(1000) NULL,
  submitted_at DATETIME NULL,
  reviewed_by CHAR(36) NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_commission_fees_sale (sale_transaction_id),
  KEY idx_commission_fees_member_status (commissioner_id, status, created_at),
  KEY idx_commission_fees_status_created (status, created_at),
  CONSTRAINT fk_commission_fees_transaction FOREIGN KEY (sale_transaction_id)
    REFERENCES company_transactions(id) ON DELETE CASCADE,
  CONSTRAINT fk_commission_fees_commissioner FOREIGN KEY (commissioner_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_commission_fees_reviewer FOREIGN KEY (reviewed_by)
    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
