const endpoint = import.meta.env.MODE === 'artifact'
  ? undefined
  : import.meta.env.VITE_FOOD_RECOGNITION_URL?.trim() || (import.meta.env.MODE === 'cloudflare' ? '/api/recognize-food' : undefined);

export const remoteFoodEnabled = Boolean(endpoint);
let accessCode = '';

export function getFoodAccessCode() {
  return accessCode;
}

export function setFoodAccessCode(code: string) {
  accessCode = code;
}

export async function requestFoodRecognition(prompt: string, image?: Blob, signal?: AbortSignal) {
  if (!endpoint) throw new Error('Распознавание не подключено.');
  const body = new FormData();
  body.set('prompt', prompt);
  if (image) body.set('image', image, 'food.jpg');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessCode}` },
    credentials: 'omit',
    redirect: 'error',
    body,
    signal,
  });
  if (response.status === 401) throw new Error('Код доступа не подошёл. Вернитесь к добавлению еды и измените код.');
  if (response.status === 413) throw new Error('Снимок слишком большой. Попробуйте другой.');
  if (response.status === 429) throw new Error('Лимит распознаваний исчерпан. Попробуйте позже.');
  if (!response.ok) throw new Error('Сервис распознавания сейчас недоступен. Попробуйте позже.');
  return response.json();
}
