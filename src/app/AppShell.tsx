import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Icon, type IconName } from '@/ui/icons';
import { Sheet, StageBadge } from '@/ui/components';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Сегодня', icon: 'today' },
  { to: '/nutrition', label: 'Питание', icon: 'food' },
  { to: '/training', label: 'Тренировки', icon: 'training' },
  { to: '/progress', label: 'Прогресс', icon: 'progress' },
  { to: '/profile', label: 'Профиль', icon: 'profile' },
];

/** Действия кнопки «+». Пока модули не готовы — показываем, на каком этапе появятся. */
const QUICK_ADD: { label: string; icon: IconName; stage: number }[] = [
  { label: 'Еда', icon: 'food', stage: 3 },
  { label: 'Тренировка', icon: 'training', stage: 4 },
  { label: 'Вес', icon: 'scale', stage: 2 },
  { label: 'Самочувствие', icon: 'heart', stage: 6 },
  { label: 'Замеры', icon: 'ruler', stage: 6 },
];

export function AppShell() {
  const [quickOpen, setQuickOpen] = useState(false);
  return (
    <div className="shell">
      <nav className="nav" aria-label="Основные разделы">
        <div className="nav-brand">
          <img src="/icon.svg" alt="" width={32} height={32} />
          <span>FitCore</span>
        </div>
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-item">
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <main className="content">
        <Outlet />
      </main>

      <button type="button" className="fab" aria-label="Быстрое добавление" onClick={() => setQuickOpen(true)}>
        <Icon name="plus" size={26} />
      </button>

      <Sheet open={quickOpen} onClose={() => setQuickOpen(false)} title="Добавить">
        <div className="quick-grid">
          {QUICK_ADD.map((a) => (
            <button key={a.label} type="button" className="quick-item" disabled title={`Появится на этапе ${a.stage}`}>
              <Icon name={a.icon} size={26} />
              <span>{a.label}</span>
              <StageBadge stage={a.stage} />
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
