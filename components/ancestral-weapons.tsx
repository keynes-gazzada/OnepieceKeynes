import Image from 'next/image';

export const ancestralWeapons = ['Poseidon', 'Pluton', 'Uranus'] as const;
type Weapon = (typeof ancestralWeapons)[number];

export function AncestralWeapons({
  used,
  groupLabel,
  disabled,
  onChange,
}: {
  used: readonly string[];
  groupLabel: string;
  disabled?: boolean;
  onChange?: (weapon: Weapon, checked: boolean) => void;
}) {
  return (
    <div className="ancestral-weapons" role="group" aria-label={groupLabel}>
      {ancestralWeapons.map((weapon) => {
        const active = used.includes(weapon);
        const status = active ? 'Utilizzata' : 'Non utilizzata';
        const content = (
          <>
            <Image src={'/images/' + weapon.toLowerCase() + '.png'} alt="" width={40} height={40} />
            <span className="weapon-indicator" aria-hidden="true">
              {active ? '✓' : '–'}
            </span>
          </>
        );
        const title = weapon + ' · ' + status;
        return onChange ? (
          <label key={weapon} className="ancestral-weapon" data-used={active} title={title}>
            <input
              type="checkbox"
              aria-label={weapon}
              checked={active}
              disabled={disabled}
              onChange={(event) => onChange(weapon, event.target.checked)}
            />
            {content}
          </label>
        ) : (
          <span
            key={weapon}
            className="ancestral-weapon"
            data-used={active}
            title={title}
            role="img"
            aria-label={title}
          >
            {content}
          </span>
        );
      })}
    </div>
  );
}
