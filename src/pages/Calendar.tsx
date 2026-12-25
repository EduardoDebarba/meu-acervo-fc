import React, { useEffect, useMemo, useState } from 'react';
import { collection, query, where, onSnapshot, limit } from 'firebase/firestore';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Shirt as ShirtIcon,
  ArrowRight,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { Shirt, OperationType } from '../types';
import { handleFirestoreError, cn } from '../lib/utils';
import { Card, CardContent } from '../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { buttonVariants } from '../components/ui/button';

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAYS_FULL = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_SHORT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

interface ParsedDate {
  year: number;
  month: number; // 0-11
  day: number; // 1-31
  key: string; // YYYY-MM-DD
}

function parsePurchaseDate(raw?: string): ParsedDate | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Match YYYY-MM-DD (or start of ISO string) directly to avoid UTC timezone shift
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    if (
      year >= 1900 &&
      year <= 2100 &&
      month >= 0 &&
      month <= 11 &&
      day >= 1 &&
      day <= 31
    ) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return { year, month, day, key: `${year}-${mm}-${dd}` };
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = parsed.getMonth();
  const day = parsed.getDate();
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { year, month, day, key: `${year}-${mm}-${dd}` };
}

function ShirtThumbnail({
  shirt,
  className,
  iconClassName = 'h-5 w-5',
}: {
  shirt: Shirt;
  className?: string;
  iconClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = shirt.imageUrls && shirt.imageUrls.length > 0 ? shirt.imageUrls[0] : null;

  if (!src || failed) {
    return (
      <div
        className={cn(
          'flex h-full w-full items-center justify-center bg-muted/60 text-muted-foreground',
          className
        )}
      >
        <ShirtIcon className={iconClassName} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${shirt.team} ${shirt.season}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn('h-full w-full object-contain', className)}
    />
  );
}

interface CalendarCell {
  date: Date;
  year: number;
  month: number;
  day: number;
  key: string;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export function Calendar() {
  const { user } = useAuth();
  const [shirts, setShirts] = useState<Shirt[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasInitializedMonth, setHasInitializedMonth] = useState(false);

  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => {
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${today.getFullYear()}-${mm}-${dd}`;
  }, [today]);

  const [viewYear, setViewYear] = useState<number>(today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(today.getMonth());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'shirts'),
      where('userId', '==', user.uid),
      limit(500)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })) as Shirt[];
        setShirts(data);
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'shirts');
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user]);

  const { shirtsByDate, availableYears, latestPurchase } = useMemo(() => {
    const map = new Map<string, Shirt[]>();
    const yearsSet = new Set<number>([today.getFullYear()]);
    let latest: ParsedDate | null = null;

    shirts.forEach((shirt) => {
      const parsed = parsePurchaseDate(shirt.purchaseDate);
      if (!parsed) {
        return;
      }

      yearsSet.add(parsed.year);
      if (!latest || parsed.key > latest.key) {
        latest = parsed;
      }

      const list = map.get(parsed.key) || [];
      list.push(shirt);
      map.set(parsed.key, list);
    });

    // Sort shirts inside each day deterministically by createdAt desc
    map.forEach((list) => {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    });

    return {
      shirtsByDate: map,
      availableYears: Array.from(yearsSet).sort((a, b) => b - a),
      latestPurchase: latest,
    };
  }, [shirts, today]);

  // Default to the latest purchase month if the current month has no shirts yet
  useEffect(() => {
    if (loading || hasInitializedMonth) return;

    const currentPrefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const hasCurrentMonth = Array.from(shirtsByDate.keys()).some((key) =>
      key.startsWith(currentPrefix)
    );

    if (!hasCurrentMonth && latestPurchase) {
      setViewYear(latestPurchase.year);
      setViewMonth(latestPurchase.month);
    }

    setHasInitializedMonth(true);
  }, [loading, hasInitializedMonth, shirtsByDate, latestPurchase, today]);

  const calendarCells = useMemo<CalendarCell[]>(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0 (Sun) - 6 (Sat)
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    const cells: CalendarCell[] = [];
    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(viewYear, viewMonth, 1 - startWeekday + i);
      const year = cellDate.getFullYear();
      const month = cellDate.getMonth();
      const day = cellDate.getDate();
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

      cells.push({
        date: cellDate,
        year,
        month,
        day,
        key,
        inCurrentMonth: month === viewMonth && year === viewYear,
        isToday: key === todayKey,
      });
    }
    return cells;
  }, [viewYear, viewMonth, todayKey]);

  const monthAcquisitions = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    const entries: { key: string; day: number; shirt: Shirt }[] = [];

    shirtsByDate.forEach((list, key) => {
      if (key.startsWith(prefix)) {
        const day = parseInt(key.slice(8, 10), 10);
        list.forEach((shirt) => {
          entries.push({ key, day, shirt });
        });
      }
    });

    entries.sort((a, b) => a.day - b.day || (b.shirt.createdAt || 0) - (a.shirt.createdAt || 0));
    return entries;
  }, [shirtsByDate, viewYear, viewMonth]);

  const monthTotalSpent = useMemo(
    () => monthAcquisitions.reduce((sum, item) => sum + (Number(item.shirt.price) || 0), 0),
    [monthAcquisitions]
  );

  const selectedDayShirts = selectedDayKey ? shirtsByDate.get(selectedDayKey) || [] : [];
  const selectedDayTotal = selectedDayShirts.reduce(
    (sum, s) => sum + (Number(s.price) || 0),
    0
  );

  const formatSelectedDayHeading = (key: string | null) => {
    if (!key) return '';
    const parsed = parsePurchaseDate(key);
    if (!parsed) return key;
    return `${parsed.day} de ${MONTH_NAMES[parsed.month].toLowerCase()} de ${parsed.year}`;
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
  };

  const isViewingCurrentMonth =
    viewYear === today.getFullYear() && viewMonth === today.getMonth();

  // Ensure the currently viewed year is always selectable even if it has no purchases
  const yearOptions = useMemo(() => {
    const set = new Set<number>(availableYears);
    set.add(viewYear);
    return Array.from(set).sort((a, b) => b - a);
  }, [availableYears, viewYear]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-foreground border-t-transparent"></div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Calendário de Aquisições</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground tabular-nums">
            <span>
              {monthAcquisitions.length === 0
                ? 'Nenhuma compra registrada neste mês'
                : monthAcquisitions.length === 1
                  ? '1 camisa adquirida'
                  : `${monthAcquisitions.length} camisas adquiridas`}
            </span>
            {monthAcquisitions.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground">
                  {currencyFormatter.format(monthTotalSpent)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Navigation controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Mês anterior"
              className={cn(
                buttonVariants({ variant: 'outline', size: 'icon' }),
                'h-10 w-10 shrink-0'
              )}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <Select
              value={String(viewMonth)}
              onValueChange={(val) => setViewMonth(Number(val))}
            >
              <SelectTrigger className="h-10 w-[132px] font-medium" aria-label="Selecionar mês">
                <SelectValue placeholder="Mês">{MONTH_NAMES[viewMonth]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {MONTH_NAMES.map((name, idx) => (
                  <SelectItem key={name} value={String(idx)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={String(viewYear)}
              onValueChange={(val) => setViewYear(Number(val))}
            >
              <SelectTrigger className="h-10 w-[90px] font-medium tabular-nums" aria-label="Selecionar ano">
                <SelectValue placeholder="Ano">{viewYear}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Próximo mês"
              className={cn(
                buttonVariants({ variant: 'outline', size: 'icon' }),
                'h-10 w-10 shrink-0'
              )}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {!isViewingCurrentMonth && (
            <button
              type="button"
              onClick={handleGoToday}
              className={cn(buttonVariants({ variant: 'outline' }), 'h-10 px-3 whitespace-nowrap shrink-0')}
            >
              Hoje
            </button>
          )}
        </div>
      </div>

      {/* Calendar Grid */}
      <Card className="overflow-hidden border border-border py-0 gap-0 ring-0">
        <CardContent className="p-0">
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-border bg-muted/40">
            {WEEKDAYS_FULL.map((day, idx) => (
              <div
                key={day}
                className="py-2.5 text-center text-xs font-medium text-muted-foreground sm:py-3 sm:text-sm"
              >
                <span className="hidden sm:inline">{day}</span>
                <span className="sm:hidden">{WEEKDAYS_SHORT[idx]}</span>
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-px bg-border">
            {calendarCells.map((cell) => {
              const dayShirts = shirtsByDate.get(cell.key) || [];
              const hasShirts = dayShirts.length > 0;
              const primaryShirt = hasShirts ? dayShirts[0] : null;
              const extraCount = dayShirts.length - 1;

              const baseCellClasses = cn(
                'relative flex flex-col aspect-square sm:aspect-[4/3] lg:min-h-[118px] lg:aspect-auto p-1 sm:p-1.5 text-left transition-colors',
                !cell.inCurrentMonth && 'bg-background text-muted-foreground/60',
                cell.inCurrentMonth && 'bg-card text-foreground',
                cell.isToday && 'ring-2 ring-inset ring-primary/60'
              );

              if (hasShirts && primaryShirt) {
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDayKey(cell.key)}
                    aria-label={`${cell.day} de ${MONTH_NAMES[cell.month].toLowerCase()} de ${cell.year}: ${dayShirts.length} ${dayShirts.length === 1 ? 'camisa' : 'camisas'}`}
                    className={cn(
                      baseCellClasses,
                      'group cursor-pointer overflow-hidden hover:bg-accent/40 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
                    )}
                  >
                    {/* Thumbnail filling the day cell */}
                    <div
                      className={cn(
                        'absolute inset-1 sm:inset-1.5 overflow-hidden rounded-md border border-border/50 transition-transform duration-200 group-hover:scale-[1.03]',
                        !cell.inCurrentMonth && 'opacity-45'
                      )}
                      style={{ backgroundColor: primaryShirt.imageBgColor || '#FFFFFF' }}
                    >
                      <ShirtThumbnail
                        shirt={primaryShirt}
                        iconClassName="h-5 w-5 sm:h-7 sm:w-7"
                      />
                    </div>

                    {/* Day Number Overlay */}
                    <span
                      className={cn(
                        'relative z-10 inline-flex h-5 min-w-[20px] sm:h-6 sm:min-w-[24px] items-center justify-center rounded px-1 text-[11px] sm:text-xs font-semibold tabular-nums leading-none shadow-sm',
                        cell.isToday
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-background/90 text-foreground border border-border/60 backdrop-blur-xs'
                      )}
                    >
                      {cell.day}
                    </span>

                    {/* Multiple shirts indicator */}
                    {extraCount > 0 && (
                      <span className="absolute right-1.5 bottom-1.5 sm:right-2.5 sm:bottom-2.5 z-10 inline-flex items-center justify-center rounded bg-foreground/90 px-1.5 py-0.5 text-[10px] sm:text-xs font-semibold tabular-nums leading-none text-background shadow-sm">
                        +{extraCount}
                      </span>
                    )}

                    {/* Team caption on larger desktop screens */}
                    <div className="pointer-events-none relative z-10 mt-auto hidden xl:flex">
                      <span
                        className={cn(
                          'max-w-full truncate rounded bg-background/90 px-1.5 py-0.5 text-[11px] font-medium text-foreground shadow-sm border border-border/50 backdrop-blur-xs',
                          extraCount > 0 && 'mr-9'
                        )}
                      >
                        {primaryShirt.team}
                      </span>
                    </div>
                  </button>
                );
              }

              return (
                <div key={cell.key} className={baseCellClasses}>
                  <span
                    className={cn(
                      'inline-flex h-5 min-w-[20px] sm:h-6 sm:min-w-[24px] items-center justify-center rounded px-1 text-[11px] sm:text-xs font-medium tabular-nums leading-none',
                      cell.isToday && 'bg-primary text-primary-foreground font-semibold'
                    )}
                  >
                    {cell.day}
                  </span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Day Detail Modal */}
      <Dialog
        open={Boolean(selectedDayKey)}
        onOpenChange={(open) => {
          if (!open) setSelectedDayKey(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {formatSelectedDayHeading(selectedDayKey)}
            </DialogTitle>
            <DialogDescription className="tabular-nums">
              {selectedDayShirts.length === 1
                ? `1 camisa adquirida · ${currencyFormatter.format(selectedDayTotal)}`
                : `${selectedDayShirts.length} camisas adquiridas · Total: ${currencyFormatter.format(selectedDayTotal)}`}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1 pt-2">
            {selectedDayShirts.map((shirt) => (
              <div
                key={shirt.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center"
              >
                <div
                  className="mx-auto aspect-square h-36 w-36 shrink-0 overflow-hidden rounded-lg border border-border/50 sm:mx-0 sm:h-24 sm:w-24"
                  style={{ backgroundColor: shirt.imageBgColor || '#FFFFFF' }}
                >
                  <ShirtThumbnail shirt={shirt} iconClassName="h-8 w-8" />
                </div>

                <div className="min-w-0 flex-1 space-y-1 text-center sm:text-left">
                  <h3 className="truncate text-base font-bold text-foreground">
                    {shirt.team}
                  </h3>
                  <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted-foreground sm:justify-start">
                    <span>{shirt.season}</span>
                    <span aria-hidden="true">·</span>
                    <span>{shirt.brand}</span>
                    <span aria-hidden="true">·</span>
                    <span>{shirt.type}</span>
                    {shirt.size && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Tam. {shirt.size}</span>
                      </>
                    )}
                  </div>
                  {shirt.purchaseLocation && (
                    <p className="truncate text-xs text-muted-foreground">
                      {shirt.purchaseLocation}
                    </p>
                  )}
                  <p className="pt-0.5 text-sm font-semibold text-foreground tabular-nums">
                    {currencyFormatter.format(shirt.price || 0)}
                  </p>
                </div>

                <Link
                  to={`/collection/${shirt.id}`}
                  onClick={() => setSelectedDayKey(null)}
                  className={cn(
                    buttonVariants({ variant: 'default', size: 'sm' }),
                    'h-9 w-full shrink-0 gap-1.5 px-3 sm:w-auto'
                  )}
                >
                  Ver Detalhes
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
