-- Movimientos que no son compras ni ventas: dividendos, cupones, intereses, comisiones cobradas aparte y desdoblamientos.
-- Y la posición inicial de los extractos que solo traen posiciones (sin historia de movimientos).
-- Los mismos tipos que TipoMovimiento en src/motor/tipos.ts.

alter table silver.movimientos drop constraint if exists movimientos_tipo_check;
alter table silver.movimientos drop constraint if exists movimientos_check;

alter table silver.movimientos add constraint movimientos_tipo_check check (tipo in (
  'Ingreso', 'Retirada', 'Compra', 'Venta', 'Traspaso salida', 'Traspaso entrada',
  'Dividendo', 'Cupón', 'Interés', 'Comisión', 'Desdoblamiento', 'Posición inicial'
));

-- El efectivo nunca lleva ISIN. Intereses y comisiones pueden ser de la cuenta o de un producto. El resto, siempre de un producto.
alter table silver.movimientos add constraint movimientos_isin_check check (
  case
    when tipo in ('Ingreso', 'Retirada') then isin is null
    when tipo in ('Interés', 'Comisión') then true
    else isin is not null
  end
);

comment on column silver.movimientos.importe is
  'En euros y sin signo. En dividendos, cupones e intereses, el bruto (antes de retención). En un desdoblamiento, 0.';
