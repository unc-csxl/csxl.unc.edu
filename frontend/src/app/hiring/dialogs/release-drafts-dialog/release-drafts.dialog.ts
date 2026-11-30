import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Term } from 'src/app/academics/academics.models';
import {
  OfferWorkflowService,
  localMinute,
  message,
  toInstant
} from '../../offers/offer-workflow.service';

interface DraftReleasePreview {
  count: number;
  draft_signature: string;
  default_deadline: string | null;
}

@Component({
  selector: 'hiring-release-drafts-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule
  ],
  templateUrl: './release-drafts.dialog.html'
})
export class ReleaseDraftsDialog {
  readonly term = inject<Term>(MAT_DIALOG_DATA);
  private dialog = inject(MatDialogRef<ReleaseDraftsDialog, number>);
  private api = inject(OfferWorkflowService);
  private readonly path = 'admin/' + this.term.id + '/release-drafts';
  private commandKey = crypto.randomUUID();
  readonly preview = signal<DraftReleasePreview | undefined>(undefined);
  readonly deadline = signal('');
  readonly busy = signal(false);
  readonly error = signal('');

  constructor() {
    void this.loadPreview();
  }

  async loadPreview(notice = ''): Promise<void> {
    this.preview.set(undefined);
    this.error.set(notice);
    try {
      const preview = await this.api.get<DraftReleasePreview>(this.path);
      if (
        !this.deadline() &&
        preview.default_deadline &&
        Date.parse(preview.default_deadline) > Date.now()
      ) {
        this.deadline.set(localMinute(preview.default_deadline, true));
      }
      this.preview.set(preview);
      this.commandKey = crypto.randomUUID();
    } catch (error: unknown) {
      this.error.set(message(error));
    }
  }

  changeDeadline(value: string): void {
    this.deadline.set(value);
    this.commandKey = crypto.randomUUID();
    this.error.set('');
  }

  async release(): Promise<void> {
    const preview = this.preview();
    if (!preview?.count || this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    this.dialog.disableClose = true;
    try {
      const deadline = toInstant(this.deadline(), true);
      if (Date.parse(deadline) <= Date.now())
        throw new Error('Choose a future response deadline.');
      const result = await this.api.write<{ released_count: number }>(
        'POST',
        this.path,
        {
          command_key: this.commandKey,
          draft_signature: preview.draft_signature,
          deadline
        }
      );
      this.dialog.close(result.released_count);
    } catch (error: unknown) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        await this.loadPreview(message(error));
      } else {
        this.error.set(message(error));
      }
    } finally {
      this.busy.set(false);
      this.dialog.disableClose = false;
    }
  }
}
