import { useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { NativeSelect } from './ui/native-select';
import { Button } from './ui/button';

type Picker = {
  kind: 'picker';
  anchor: string;
  now: string;
  range: string;
  destination: string;
};
type Filters = {
  kind: 'filters';
  action: string;
  clear: string;
  fields: [string, string, string[][]][];
  selected: Record<string, string[]>;
  free: boolean;
  hidden: Record<string, string>;
};

function MonthPicker({ anchor, now, range, destination }: Picker) {
  const [year, setYear] = useState(Number(anchor.slice(0, 4)));
  const current = Number(now.slice(0, 4));
  const years = Array.from({ length: 5 }, (_, i) => current + i - 1);
  const initial = Number(anchor.slice(0, 4));
  if (!years.includes(initial)) years.push(initial);
  const href = (month?: number) => {
    const [path, query] = destination.split('?');
    const params = new URLSearchParams(query);
    params.set('donem', month ? 'month' : 'year');
    params.set('tarih', year + '-' + String(month || 1).padStart(2, '0') + '-01');
    return path + '?' + params;
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Ay ve yıl seç</DialogTitle>
      </DialogHeader>
      <div className="rc-year">
        <NativeSelect aria-label="Yıl" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.sort().map((y) => (
            <option key={y}>{y}</option>
          ))}
        </NativeSelect>
        <Button asChild variant="ghost">
          <a href={href()}>Tüm yılı göster</a>
        </Button>
      </div>
      <div className="rc-month-grid">
        {Array.from({ length: 12 }, (_, index) => {
          const date = year + '-' + String(index + 1).padStart(2, '0');
          const active = range !== 'year' && anchor.startsWith(date);
          const name = new Date(year, index, 1).toLocaleString('tr-TR', { month: 'long' });
          return (
            <Button key={date} asChild variant={active ? 'default' : 'outline'}>
              <a href={href(index + 1)} aria-current={active ? 'date' : undefined}>
                {name}
              </a>
            </Button>
          );
        })}
      </div>
    </>
  );
}

function FilterForm({ action, clear, fields, selected, free, hidden }: Filters) {
  return (
    <form action={action} className="rc-filter-form">
      <DialogHeader>
        <DialogTitle>Filtreler</DialogTitle>
      </DialogHeader>
      {Object.entries(hidden).map(([key, value]) => (
        <input type="hidden" key={key} name={key} value={value} />
      ))}
      <div className="rc-filter-body">
        {fields.map(([key, title, items]) => (
          <fieldset key={key}>
            <legend>{title}</legend>
            <div>
              {items.map(([value, text]) => (
                <label key={value}>
                  <input type="checkbox" name={key} value={value} defaultChecked={selected[key].includes(value)} />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <label>
          <input type="checkbox" name="ucretsiz" defaultChecked={free} />
          Ücretsiz oyunlar
        </label>
      </div>
      <DialogFooter className="flex-row justify-between">
        <Button asChild variant="ghost">
          <a href={clear}>Temizle</a>
        </Button>
        <Button type="submit">Uygula</Button>
      </DialogFooter>
    </form>
  );
}

export default function CalendarDialog(props: (Picker | Filters) & { children: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger render={props.kind === 'filters' ? <Button variant="outline" /> : undefined}>{props.children}</DialogTrigger>
      <DialogContent className={props.kind === 'filters' ? 'rc-popup sm:max-w-xl' : 'rc-popup sm:max-w-md'}>
        {props.kind === 'picker' ? <MonthPicker {...props} /> : <FilterForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}
