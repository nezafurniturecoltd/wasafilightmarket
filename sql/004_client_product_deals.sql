UPDATE products p
JOIN users u ON u.id = p.seller_id
SET p.status = 'pending_approval'
WHERE u.role = 'buyer' AND p.status = 'available';

CREATE TABLE IF NOT EXISTS client_product_deals (
  id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  status ENUM('interested', 'offer_sent', 'accepted', 'declined', 'cancelled', 'completed') NOT NULL DEFAULT 'interested',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_client_product_deal_member (product_id, member_id),
  KEY idx_client_product_deals_product_status (product_id, status, created_at),
  KEY idx_client_product_deals_member_status (member_id, status, updated_at),
  CONSTRAINT fk_client_product_deals_product FOREIGN KEY (product_id)
    REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_client_product_deals_member FOREIGN KEY (member_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
