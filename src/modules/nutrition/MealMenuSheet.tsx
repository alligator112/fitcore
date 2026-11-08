import { useState } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import { nutritionService } from '@/app/services';
import { addDays } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { Button, Sheet } from '@/ui/components';
import { AUTO_FOCUS, Field, TextInput } from '@/ui/forms';
import { MEAL_LABEL, sum, type MealTypeKey } from './calc';

/** Действия с приёмом пищи: повторить вчерашний, сохранить как шаблон, добавить из шаблона. */
export function MealMenuSheet({
  open,
  onClose,
  userId,
  date,
  mealType,
  hasItems,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  date: string;
  mealType: MealTypeKey;
  hasItems: boolean;
}) {
  const [mode, setMode] = useState<'menu' | 'save'>('menu');
  const [name, setName] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const templates = useDbQuery(() => (open ? nutritionService.listTemplates(userId) : Promise.resolve([])), [open, userId]);
  if (!open) return null;

  const close = () => {
    setMode('menu');
    setMessage(null);
    setName('');
    onClose();
  };

  async function run(fn: () => Promise<unknown>, okClose = true) {
    try {
      await fn();
      if (okClose) close();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Ошибка' });
    }
  }

  const label = MEAL_LABEL[mealType];

  return (
    <Sheet open onClose={close} title={label}>
      {mode === 'menu' ? (
        <div className="sheet-form">
          <Button
            variant="secondary"
            onClick={() => run(() => nutritionService.copyMeal(userId, { date: addDays(date, -1), mealType }, { date, mealType }))}
          >
            Повторить {label.toLowerCase()} со вчера
          </Button>
          {hasItems && (
            <Button variant="secondary" onClick={() => setMode('save')}>
              Сохранить как шаблон
            </Button>
          )}
          {templates && templates.length > 0 && (
            <div className="field">
              <span className="field-label">Добавить из шаблона</span>
              <ul className="food-list">
                {templates.map((t) => (
                  <li key={t.id} className="template-row">
                    <button type="button" className="food-option" onClick={() => run(() => nutritionService.applyTemplate(userId, t.id, date, mealType))}>
                      <span className="food-name">{t.name}</span>
                      <span className="food-meta">
                        {t.items.length} прод. · {formatNumber(sum(t.items).kcal)} ккал
                      </span>
                    </button>
                    <button type="button" className="icon-btn small" aria-label={`Удалить шаблон «${t.name}»`} onClick={() => run(() => nutritionService.deleteTemplate(userId, t.id), false)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {message && <p className={`msg ${message.ok ? 'msg-ok' : 'msg-error'}`}>{message.text}</p>}
        </div>
      ) : (
        <form
          className="sheet-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => nutritionService.saveTemplate(userId, name, date, mealType));
          }}
        >
          <Field label="Название шаблона">{(fp) => <TextInput {...fp} value={name} onChange={(e) => setName(e.target.value)} placeholder="Мой обычный завтрак" autoFocus={AUTO_FOCUS} maxLength={80} />}</Field>
          {message && <p className="msg msg-error">{message.text}</p>}
          <div className="btn-row">
            <Button type="submit">Сохранить шаблон</Button>
            <Button variant="ghost" onClick={() => setMode('menu')}>
              Назад
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
