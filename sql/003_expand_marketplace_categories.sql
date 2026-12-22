INSERT INTO categories (id, parent_id, name, slug, is_active)
SELECT UUID(), NULL, additions.name, additions.slug, 1
FROM (
  SELECT 'Home & Garden' AS name, 'home-garden' AS slug UNION ALL
  SELECT 'Agriculture', 'agriculture' UNION ALL
  SELECT 'Fashion & Accessories', 'fashion-accessories' UNION ALL
  SELECT 'Business & Services', 'business-services'
) additions
WHERE NOT EXISTS (
  SELECT 1 FROM categories existing
  WHERE existing.parent_id IS NULL AND existing.slug = additions.slug
);

INSERT INTO categories (id, parent_id, name, slug, is_active)
SELECT UUID(), parent.id, additions.name, NULL, 1
FROM (
  SELECT 'electronics' AS parent_slug, 'Tablets and e-readers' AS name UNION ALL
  SELECT 'electronics', 'Printers and scanners' UNION ALL
  SELECT 'electronics', 'Networking equipment' UNION ALL
  SELECT 'electronics', 'Smart home devices' UNION ALL
  SELECT 'vehicles', 'Electric vehicles' UNION ALL
  SELECT 'vehicles', 'Vans' UNION ALL
  SELECT 'vehicles', 'Vehicle accessories' UNION ALL
  SELECT 'houses', 'Apartments for sale' UNION ALL
  SELECT 'houses', 'Apartments for rent' UNION ALL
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
) additions
JOIN categories parent
  ON parent.slug = additions.parent_slug AND parent.parent_id IS NULL
WHERE NOT EXISTS (
  SELECT 1 FROM categories existing
  WHERE existing.parent_id = parent.id AND existing.name = additions.name
);
