-- F2 (Pagos): bienvenida del coach y mensajes ya pagados. Escrita a mano (pagos-f2-diseno.md §0b).
-- Aditiva: dos columnas con DEFAULT; las filas existentes reciben 10 de bienvenida y 0 pagados (decisión (a) del dueño, 21-dic).
ALTER TABLE "CoachFreeMessages" ADD COLUMN "paid_left" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "welcome_remaining" INTEGER NOT NULL DEFAULT 10;
