import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { getDaySummary, invalidCollaborationTimeRanges } from './calendar.js';
import { DayCardComponent } from './day-card.component';

@Component({
  imports: [CommonModule, DayCardComponent],
  selector: 'app-calendar-view',
  templateUrl: './calendar-view.component.html'
})
export class CalendarViewComponent {
  @Input({ required: true }) monthDays: any[] = [];
  @Input({ required: true }) weeks: any[][] = [];
  @Input({ required: true }) config: any;
  @Input({ required: true }) today = '';
  @Input() projectId: string | null = null;
  @Input() people: any[] = [];
  @Input() collaborations: any[] = [];
  @Input() historySize = 10;
  @Output() batchRequested = new EventEmitter<void>();
  @Output() changed = new EventEmitter<void>();
  @Output() dayCollapsed = new EventEmitter<any>();

  summary(day: any): any {
    return getDaySummary(day);
  }

  hasInvalidTimeRanges(day: any): boolean {
    return invalidCollaborationTimeRanges(day, this.config).size > 0;
  }

  scrollToDay(dateKey: string): void {
    document.getElementById(`day-${dateKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}