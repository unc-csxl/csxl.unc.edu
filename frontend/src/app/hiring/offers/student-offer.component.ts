import { CommonModule } from '@angular/common';
import {
  afterNextRender,
  Component,
  ElementRef,
  Injector,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { ProfileService } from '../../profile/profile.service';
import {
  Placement,
  OfferWorkflowService,
  deadlineLabel,
  hiringStatusLabel,
  message
} from './offer-workflow.service';

@Component({
  selector: 'hiring-student-offer',
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    RouterLink
  ],
  templateUrl: './student-offer.component.html',
  styleUrls: ['./offers.css', './student-offer.component.css']
})
export class StudentOfferComponent implements OnChanges {
  @Input({ required: true }) row!: Placement;
  @Input() focused = false;
  @ViewChild('title') title?: ElementRef<HTMLElement>;
  @ViewChild('confirmation')
  private confirmation!: ElementRef<HTMLDialogElement>;
  @ViewChild('confirmTitle') confirmTitle?: ElementRef<HTMLElement>;
  @Output() saved = new EventEmitter<void>();
  private api = inject(OfferWorkflowService);
  private profile = inject(ProfileService);
  label = deadlineLabel;
  readonly statusLabel = hiringStatusLabel;
  private injector = inject(Injector);
  decision: 'Accept' | 'Decline' | null = null;
  busy = false;
  error = '';
  private key = '';
  ngOnChanges(changes: SimpleChanges) {
    if (changes['focused'] && this.focused) this.focusHeading();
    const previous: Placement | undefined = changes['row']?.previousValue;
    if (
      previous &&
      (previous.revision !== this.row.revision ||
        previous.offer_id !== this.row.offer_id)
    ) {
      this.closeConfirmation();
    }
  }
  get currentReceipt() {
    return this.row.receipts.find(
      (receipt) => receipt.version === this.row.version
    );
  }
  get previousReceipts() {
    return this.row.receipts.filter(
      (receipt) => receipt.version < this.row.version
    );
  }
  private focusHeading() {
    afterNextRender(
      () => {
        this.title?.nativeElement.focus();
      },
      { injector: this.injector }
    );
  }
  private closeConfirmation() {
    this.confirmation.nativeElement.close();
    this.decision = null;
    this.error = '';
  }
  cancel(event?: Event) {
    event?.preventDefault();
    if (!this.busy) this.closeConfirmation();
  }
  choose(value: 'Accept' | 'Decline') {
    this.decision = value;
    this.key = crypto.randomUUID();
    this.error = '';
    afterNextRender(
      () => {
        if (this.decision && !this.confirmation.nativeElement.open) {
          this.confirmation.nativeElement.showModal();
          this.confirmTitle?.nativeElement.focus();
        }
      },
      { injector: this.injector }
    );
  }
  reload() {
    this.closeConfirmation();
    this.saved.emit();
    this.focusHeading();
  }
  async submit() {
    if (this.busy || !this.decision) return;
    this.busy = true;
    try {
      await this.api.write('PUT', 'offers/' + this.row.offer_id + '/decision', {
        decision: this.decision,
        revision: this.row.revision,
        command_key: this.key
      });
      this.profile.removeAnsweredTAOffer(this.row.id);
      this.reload();
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
}
