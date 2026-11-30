import { Component, Input, effect, inject, input, model } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  ChangeCase,
  Level,
  Queue,
  OfferWorkflowService,
  message
} from './offer-workflow.service';

@Component({
  selector: 'hiring-change-queue',
  imports: [CommonModule, FormsModule, MatButtonModule],
  templateUrl: './change-queue.component.html',
  styleUrls: ['./offers.css', './change-queue.component.css']
})
export class ChangeQueueComponent {
  termId = input.required<string>();
  refresh = input(0);
  @Input() audience: 'lead' | 'hr' = 'hr';
  api = inject(OfferWorkflowService);
  queue?: Queue;
  showResolved = model(false);
  caseId = 0;
  action = '';
  reference = '';
  date = '';
  confirmed = false;
  error = '';
  busy = false;
  processed = '';
  key = '';
  levels: Level[] = [];
  levelId: number | null = null;
  constructor() {
    effect(() => {
      this.refresh();
      this.processed = '';
      void this.load();
    });
  }
  private request = 0;
  async load() {
    const request = ++this.request;
    this.error = '';
    const term = this.termId();
    try {
      const queue = await this.api.get<Queue>('hr/changes', {
        term_id: term,
        status: this.showResolved() ? '' : 'Open,Acknowledged'
      });
      if (request === this.request) this.queue = queue;
    } catch (e) {
      if (request === this.request) this.error = message(e);
    }
  }
  earlierChangePending(change: ChangeCase) {
    return this.queue?.items.some(
      (item) =>
        item.kind === change.kind &&
        item.assignment_id === change.assignment_id &&
        item.id < change.id &&
        item.case_status !== 'Resolved'
    );
  }
  async markProcessed(change: ChangeCase) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.processed = '';
    try {
      await this.api.write('POST', 'hr/changes/' + change.id + '/actions', {
        command_key: crypto.randomUUID(),
        revision: change.case_revision,
        action: 'Mark as Processed'
      });
      this.processed =
        'Payroll change processed for ' +
        change.terms.student +
        ' · ' +
        change.terms.course +
        '.';
      await this.load();
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
  choices(c: ChangeCase) {
    if (this.audience === 'lead' && this.queue?.lead) {
      return c.instruction === 'Review only'
        ? ['Authorize end', 'Withdraw request', 'Correct case']
        : ['Correct case'];
    }
    if (!this.queue?.hr || c.case_status === 'Resolved') return [];
    if (c.case_status === 'Open') return ['Claim'];
    if (c.owner_id !== this.queue.actor_id) return ['Take over'];
    return c.instruction === 'Review only'
      ? ['Set follow-up']
      : ['Set follow-up', 'Resolve'];
  }
  select(c: ChangeCase, a: string) {
    this.action = a;
    this.caseId = c.id;
    this.levelId = null;
    if (
      this.audience === 'lead' &&
      a === 'Correct case' &&
      c.kind === 'Terms change'
    )
      void this.api
        .levels()
        .then((levels) => (this.levels = levels))
        .catch((e) => (this.error = message(e)));
    this.date = '';
    this.reference = '';
    this.confirmed = false;
    this.key = crypto.randomUUID();
    this.error = '';
  }
  async submit(c: ChangeCase) {
    if (this.busy) return;
    this.busy = true;
    try {
      const a = this.action;
      if (this.audience === 'lead')
        await this.api.write(
          'POST',
          'assignment/' + c.assignment_id + '/actions',
          {
            command_key: this.key,
            revision: c.assignment_revision,
            offer_id: c.offer_id,
            case_id: c.id,
            case_revision: c.case_revision,
            action: a,
            evidence: this.reference,
            confirmed: this.confirmed,
            ...(this.levelId ? { terms: { level_id: this.levelId } } : {}),
            ...(this.date
              ? {
                  [c.kind === 'Resignation'
                    ? 'last_working_on'
                    : 'effective_on']: this.date
                }
              : {})
          }
        );
      else
        await this.api.write('POST', 'hr/changes/' + c.id + '/actions', {
          command_key: this.key,
          revision: c.case_revision,
          action: a,
          ...(this.reference ? { evidence: this.reference } : {}),
          ...(this.date ? { follow_up_on: this.date } : {})
        });
      this.caseId = 0;
      await this.load();
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
}
