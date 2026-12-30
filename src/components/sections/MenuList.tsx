type Item = { name: string; description: string; price: string };

export function MenuList({ items }: { items: Item[] }) {
  return (
    <ul className="menu-list">
      {items.map(({ name, description, price }) => (
        <li key={name} className="item">
          <span className="item-name">{name}</span>
          <span className="item-price">Rs {price}</span>
          <span className="item-about">{description}</span>
        </li>
      ))}
    </ul>
  );
}
