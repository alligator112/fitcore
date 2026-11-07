/** UUID генерируется на устройстве — при будущей синхронизации с сервером не будет конфликтов. */
export function newId(): string {
  return crypto.randomUUID();
}
