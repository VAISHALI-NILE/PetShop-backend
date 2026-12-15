// Row -> JSON in the same shape the MongoDB version returned, so the
// frontend keeps working unchanged (`_id`, camelCase dates, etc.).
export const toProduct = (r) => ({
  _id: r.id,
  name: r.name,
  description: r.description,
  price: r.price,
  image: r.image,
  stock: r.stock,
  category: r.category,
  sizes: r.sizes || [],
  discount: r.discount,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

// Never includes the password hash.
export const toUser = (r) => ({
  _id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  address: r.address,
  createdAt: r.created_at,
});
