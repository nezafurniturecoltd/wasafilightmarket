CREATE DATABASE IF NOT EXISTS wasafi_light_market
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE wasafi_light_market;

DROP TABLE IF EXISTS commission_fees;
DROP TABLE IF EXISTS business_expense_comments;
DROP TABLE IF EXISTS business_expense_ideas;
DROP TABLE IF EXISTS business_expenses;
DROP TABLE IF EXISTS company_transactions;
DROP TABLE IF EXISTS member_reviews;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS client_product_deals;
DROP TABLE IF EXISTS product_inquiries;
DROP TABLE IF EXISTS reports;
DROP TABLE IF EXISTS product_images;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS seller_profiles;
DROP TABLE IF EXISTS seller_registry;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id CHAR(36) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NULL,
  display_name VARCHAR(150) NULL,
  phone VARCHAR(40) NULL,
  phone_public TINYINT(1) NOT NULL DEFAULT 0,
  avatar_path VARCHAR(500) NULL,
  role ENUM('buyer', 'seller', 'admin') NOT NULL DEFAULT 'buyer',
  status ENUM('active', 'inactive', 'suspended') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
  id CHAR(36) NOT NULL,
  parent_id CHAR(36) NULL,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(150) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (slug),
  KEY idx_categories_parent (parent_id),
  KEY idx_categories_active (is_active),
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id)
    REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE phone_tac_catalog (
  tac CHAR(8) NOT NULL,
  brand VARCHAR(150) NOT NULL,
  model_details VARCHAR(2000) NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tac),
  KEY idx_phone_tac_brand (brand)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE seller_registry (
  employee_id VARCHAR(100) NOT NULL,
  registered_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) NULL,
  company_status ENUM('active', 'inactive', 'suspended') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE seller_profiles (
  user_id CHAR(36) NOT NULL,
  employee_registry_id VARCHAR(100) NULL,
  profile_image_path VARCHAR(500) NULL,
  nickname VARCHAR(100) NULL,
  location VARCHAR(150) NULL,
  bio TEXT NULL,
  verification_status ENUM('not_submitted', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'not_submitted',
  reviewed_by CHAR(36) NULL,
  review_notes VARCHAR(2000) NULL,
  submitted_at DATETIME NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_seller_profiles_employee (employee_registry_id),
  KEY idx_seller_profiles_status (verification_status),
  CONSTRAINT fk_seller_profiles_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_seller_profiles_employee FOREIGN KEY (employee_registry_id)
    REFERENCES seller_registry(employee_id) ON DELETE SET NULL,
  CONSTRAINT fk_seller_profiles_reviewer FOREIGN KEY (reviewed_by)
    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id CHAR(36) NOT NULL,
  seller_id CHAR(36) NOT NULL,
  category_id CHAR(36) NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  location VARCHAR(150) NULL,
  price DECIMAL(15,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'RWF',
  `condition` ENUM('new', 'used', 'refurbished', 'not_applicable') NOT NULL DEFAULT 'used',
  status ENUM('pending_approval', 'available', 'rejected', 'sold', 'suspended', 'reported') NOT NULL DEFAULT 'pending_approval',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_products_status_created (status, created_at),
  KEY idx_products_seller_created (seller_id, created_at),
  KEY idx_products_category_status (category_id, status),
  CONSTRAINT fk_products_seller FOREIGN KEY (seller_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_products_category FOREIGN KEY (category_id)
    REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_images (
  id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  storage_path VARCHAR(500) NOT NULL,
  image_name VARCHAR(255) NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product_images_product_order (product_id, sort_order),
  CONSTRAINT fk_product_images_product FOREIGN KEY (product_id)
    REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reports (
  id CHAR(36) NOT NULL,
  reporter_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  seller_id CHAR(36) NULL,
  reason ENUM('suspected_scam', 'misleading_information', 'ownership_concern', 'inappropriate_content', 'other') NOT NULL,
  description VARCHAR(5000) NOT NULL,
  status ENUM('open', 'reviewing', 'resolved', 'dismissed') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_reports_status_created (status, created_at),
  KEY idx_reports_product (product_id),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_product FOREIGN KEY (product_id)
    REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_seller FOREIGN KEY (seller_id)
    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_inquiries (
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

CREATE TABLE client_product_deals (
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

CREATE TABLE notifications (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(180) NOT NULL,
  message VARCHAR(500) NOT NULL,
  href VARCHAR(500) NOT NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user_unread_created (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE member_reviews (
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

CREATE TABLE company_transactions (
  id CHAR(36) NOT NULL,
  member_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  item_description VARCHAR(500) NULL,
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

CREATE TABLE business_expenses (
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

CREATE TABLE business_expense_comments (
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

CREATE TABLE business_expense_ideas (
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

CREATE TABLE commission_fees (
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

INSERT INTO categories (id, parent_id, name, slug, is_active) VALUES
  (UUID(), NULL, 'Electronics', 'electronics', 1),
  (UUID(), NULL, 'Vehicles', 'vehicles', 1),
  (UUID(), NULL, 'Houses', 'houses', 1),
  (UUID(), NULL, 'Land', 'land', 1),
  (UUID(), NULL, 'Home & Garden', 'home-garden', 1),
  (UUID(), NULL, 'Agriculture', 'agriculture', 1),
  (UUID(), NULL, 'Fashion & Accessories', 'fashion-accessories', 1),
  (UUID(), NULL, 'Business & Services', 'business-services', 1);

INSERT INTO categories (id, parent_id, name, slug, is_active)
SELECT UUID(), c.id, s.name, NULL, 1
FROM categories c
JOIN (
  SELECT 'electronics' AS parent_slug, 'Phones and smartphones' AS name UNION ALL
  SELECT 'electronics', 'Laptops and computers' UNION ALL
  SELECT 'electronics', 'Desktop computers' UNION ALL
  SELECT 'electronics', 'Tablets and e-readers' UNION ALL
  SELECT 'electronics', 'Televisions' UNION ALL
  SELECT 'electronics', 'Cameras and photography' UNION ALL
  SELECT 'electronics', 'Audio and speakers' UNION ALL
  SELECT 'electronics', 'Gaming devices' UNION ALL
  SELECT 'electronics', 'Printers and scanners' UNION ALL
  SELECT 'electronics', 'Networking equipment' UNION ALL
  SELECT 'electronics', 'Smart home devices' UNION ALL
  SELECT 'electronics', 'Accessories and components' UNION ALL
  SELECT 'vehicles', 'Cars' UNION ALL
  SELECT 'vehicles', 'Electric vehicles' UNION ALL
  SELECT 'vehicles', 'Motorcycles' UNION ALL
  SELECT 'vehicles', 'Buses and minibuses' UNION ALL
  SELECT 'vehicles', 'Trucks' UNION ALL
  SELECT 'vehicles', 'Vans' UNION ALL
  SELECT 'vehicles', 'Bicycles' UNION ALL
  SELECT 'vehicles', 'Commercial vehicles' UNION ALL
  SELECT 'vehicles', 'Vehicle spare parts' UNION ALL
  SELECT 'vehicles', 'Vehicle accessories' UNION ALL
  SELECT 'houses', 'Houses for sale' UNION ALL
  SELECT 'houses', 'Houses for rent' UNION ALL
  SELECT 'houses', 'Apartments' UNION ALL
  SELECT 'houses', 'Apartments for sale' UNION ALL
  SELECT 'houses', 'Apartments for rent' UNION ALL
  SELECT 'houses', 'Residential buildings' UNION ALL
  SELECT 'houses', 'Commercial buildings' UNION ALL
  SELECT 'houses', 'Commercial spaces' UNION ALL
  SELECT 'land', 'Residential land' UNION ALL
  SELECT 'land', 'Commercial land' UNION ALL
  SELECT 'land', 'Agricultural land' UNION ALL
  SELECT 'land', 'Industrial land' UNION ALL
  SELECT 'land', 'Developed plots' UNION ALL
  SELECT 'land', 'Undeveloped plots' UNION ALL
  SELECT 'land', 'Land for development' UNION ALL
  SELECT 'home-garden', 'Furniture' UNION ALL
  SELECT 'home-garden', 'Home appliances' UNION ALL
  SELECT 'home-garden', 'Kitchen and dining' UNION ALL
  SELECT 'home-garden', 'Home decor and lighting' UNION ALL
  SELECT 'home-garden', 'Garden equipment and tools' UNION ALL
  SELECT 'home-garden', 'Building materials' UNION ALL
  SELECT 'agriculture', 'Farm equipment' UNION ALL
  SELECT 'agriculture', 'Seeds and plants' UNION ALL
  SELECT 'agriculture', 'Livestock' UNION ALL
  SELECT 'agriculture', 'Poultry and livestock supplies' UNION ALL
  SELECT 'agriculture', 'Fresh produce' UNION ALL
  SELECT 'fashion-accessories', 'Clothing' UNION ALL
  SELECT 'fashion-accessories', 'Shoes' UNION ALL
  SELECT 'fashion-accessories', 'Bags' UNION ALL
  SELECT 'fashion-accessories', 'Jewelry and accessories' UNION ALL
  SELECT 'fashion-accessories', 'Beauty and personal care' UNION ALL
  SELECT 'business-services', 'Business equipment' UNION ALL
  SELECT 'business-services', 'Office supplies' UNION ALL
  SELECT 'business-services', 'Construction services' UNION ALL
  SELECT 'business-services', 'Home services' UNION ALL
  SELECT 'business-services', 'Professional services' UNION ALL
  SELECT 'business-services', 'Events and catering'
) s ON s.parent_slug = c.slug
WHERE c.parent_id IS NULL;

DELIMITER //

DROP PROCEDURE IF EXISTS submit_seller_application//
CREATE PROCEDURE submit_seller_application(
  IN p_user_id CHAR(36),
  IN p_employee_id VARCHAR(100),
  IN p_profile_image_path VARCHAR(500)
)
proc: BEGIN
  DECLARE v_role VARCHAR(20);
  DECLARE v_status VARCHAR(20);
  DECLARE v_profile_status VARCHAR(20);
  DECLARE v_exists INT DEFAULT 0;

  SELECT role, status INTO v_role, v_status
  FROM users WHERE id = p_user_id LIMIT 1;

  IF v_role IS NULL OR v_status <> 'active' THEN
    SELECT 'not_eligible' AS result;
    LEAVE proc;
  END IF;

  IF v_role = 'seller' OR v_role = 'admin' THEN
    SELECT 'not_eligible' AS result;
    LEAVE proc;
  END IF;

  SELECT COUNT(*) INTO v_exists
  FROM seller_profiles
  WHERE user_id = p_user_id
    AND verification_status = 'pending';

  IF v_exists > 0 THEN
    SELECT 'already_submitted' AS result;
    LEAVE proc;
  END IF;

  IF p_employee_id IS NULL OR CHAR_LENGTH(TRIM(p_employee_id)) < 2
     OR CHAR_LENGTH(p_employee_id) > 100 THEN
    SELECT 'employee_id_invalid' AS result;
    LEAVE proc;
  END IF;

  IF p_profile_image_path IS NULL
     OR NOT p_profile_image_path LIKE 'seller-profiles/%'
     OR CHAR_LENGTH(p_profile_image_path) > 500 THEN
    SELECT 'invalid_image_path' AS result;
    LEAVE proc;
  END IF;

  SELECT verification_status INTO v_profile_status
  FROM seller_profiles WHERE user_id = p_user_id LIMIT 1;

  INSERT INTO seller_profiles (
    user_id, employee_registry_id, profile_image_path,
    verification_status, submitted_at
  )
  VALUES (
    p_user_id, TRIM(p_employee_id), p_profile_image_path,
    'pending', CURRENT_TIMESTAMP
  )
  ON DUPLICATE KEY UPDATE
    employee_registry_id = VALUES(employee_registry_id),
    profile_image_path = VALUES(profile_image_path),
    verification_status = 'pending',
    review_notes = NULL,
    reviewed_by = NULL,
    reviewed_at = NULL,
    submitted_at = CURRENT_TIMESTAMP,
    updated_at = CURRENT_TIMESTAMP;

  SELECT 'submitted' AS result;
END//

DROP PROCEDURE IF EXISTS admin_review_seller_application//
CREATE PROCEDURE admin_review_seller_application(
  IN p_admin_id CHAR(36),
  IN p_user_id CHAR(36),
  IN p_decision VARCHAR(20),
  IN p_notes VARCHAR(2000)
)
proc: BEGIN
  DECLARE v_admin_role VARCHAR(20);
  DECLARE v_status VARCHAR(20);
  DECLARE v_employee_id VARCHAR(100);

  SELECT role INTO v_admin_role
  FROM users WHERE id = p_admin_id AND status = 'active' LIMIT 1;

  IF v_admin_role IS NULL OR v_admin_role <> 'admin' THEN
    SELECT 'review_failed' AS result;
    LEAVE proc;
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    SELECT 'invalid_review' AS result;
    LEAVE proc;
  END IF;

  SELECT verification_status, employee_registry_id
  INTO v_status, v_employee_id
  FROM seller_profiles WHERE user_id = p_user_id LIMIT 1;

  IF v_status IS NULL OR v_status <> 'pending' THEN
    SELECT 'application_not_pending' AS result;
    LEAVE proc;
  END IF;

  IF p_decision = 'approved' THEN
    IF NOT EXISTS (
      SELECT 1 FROM seller_registry
      WHERE employee_id = v_employee_id AND company_status = 'active'
    ) THEN
      SELECT 'employee_not_active' AS result;
      LEAVE proc;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM users
      WHERE id = p_user_id AND role = 'buyer' AND status = 'active'
    ) THEN
      SELECT 'account_not_eligible' AS result;
      LEAVE proc;
    END IF;

    START TRANSACTION;
    UPDATE seller_profiles
    SET verification_status = 'verified',
        review_notes = p_notes,
        reviewed_by = p_admin_id,
        reviewed_at = CURRENT_TIMESTAMP
    WHERE user_id = p_user_id;
    UPDATE users
    SET role = 'seller'
    WHERE id = p_user_id AND role = 'buyer' AND status = 'active';
    COMMIT;

    SELECT 'approved' AS result;
  ELSE
    UPDATE seller_profiles
    SET verification_status = 'rejected',
        review_notes = p_notes,
        reviewed_by = p_admin_id,
        reviewed_at = CURRENT_TIMESTAMP
    WHERE user_id = p_user_id;
    SELECT 'rejected' AS result;
  END IF;
END//

DROP PROCEDURE IF EXISTS admin_moderate_product//
CREATE PROCEDURE admin_moderate_product(
  IN p_admin_id CHAR(36),
  IN p_product_id CHAR(36),
  IN p_decision VARCHAR(20)
)
proc: BEGIN
  DECLARE v_status VARCHAR(20);

  IF NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = p_admin_id AND role = 'admin' AND status = 'active'
  ) THEN
    SELECT 'product_update_failed' AS result;
    LEAVE proc;
  END IF;

  SELECT status INTO v_status
  FROM products WHERE id = p_product_id LIMIT 1;

  IF v_status IS NULL THEN
    SELECT 'product_update_failed' AS result;
    LEAVE proc;
  END IF;

  IF v_status <> 'pending_approval' THEN
    SELECT 'product_not_pending' AS result;
    LEAVE proc;
  END IF;

  IF p_decision <> 'rejected' THEN
    SELECT 'product_update_failed' AS result;
    LEAVE proc;
  END IF;

  UPDATE products SET status = p_decision WHERE id = p_product_id;
  SELECT p_decision AS result;
END//

DROP PROCEDURE IF EXISTS admin_set_employee_status//
CREATE PROCEDURE admin_set_employee_status(
  IN p_admin_id CHAR(36),
  IN p_employee_id VARCHAR(100),
  IN p_status VARCHAR(20)
)
proc: BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = p_admin_id AND role = 'admin' AND status = 'active'
  ) THEN
    SELECT 'employee_save_failed' AS result;
    LEAVE proc;
  END IF;

  IF p_status NOT IN ('active', 'inactive', 'suspended') THEN
    SELECT 'invalid_employee' AS result;
    LEAVE proc;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM seller_registry WHERE employee_id = p_employee_id
  ) THEN
    SELECT 'invalid_employee' AS result;
    LEAVE proc;
  END IF;

  UPDATE seller_registry
  SET company_status = p_status
  WHERE employee_id = p_employee_id;

  SELECT 'updated' AS result;
END//

DELIMITER ;
