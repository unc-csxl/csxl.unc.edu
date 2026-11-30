import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { Term } from 'src/app/academics/academics.models';
import {
  OfferWorkflowService,
  message
} from '../../offers/offer-workflow.service';

interface AutomaticDraft {
  course_site_id: number;
  course: string;
  user_id: number;
  student: string;
  application_review_id: number;
  level_id: number;
  level: string;
}
interface AutomaticAssignmentResult {
  drafts: AutomaticDraft[];
}

@Component({
  selector: 'hiring-automatic-assignment-dialog',
  imports: [MatButtonModule, MatDialogModule],
  templateUrl: './automatic-assignment.dialog.html'
})
export class AutomaticAssignmentDialog {
  readonly term = inject<Term>(MAT_DIALOG_DATA);
  private dialog = inject(MatDialogRef<AutomaticAssignmentDialog>);
  private api = inject(OfferWorkflowService);
  private readonly path = 'admin/' + this.term.id + '/automatic-assignment';
  private readonly commandKey = crypto.randomUUID();
  readonly drafts = signal<AutomaticDraft[] | undefined>(undefined);
  readonly courseCount = computed(
    () => new Set(this.drafts()?.map((d) => d.course_site_id)).size
  );
  readonly saved = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');

  constructor() {
    void this.preview();
  }

  async preview(): Promise<void> {
    this.error.set('');
    try {
      this.drafts.set(
        (await this.api.get<AutomaticAssignmentResult>(this.path)).drafts
      );
    } catch (error: unknown) {
      this.error.set(message(error));
    }
  }

  async confirm(): Promise<void> {
    if (this.busy() || this.saved() || !this.drafts()?.length) return;
    this.busy.set(true);
    this.dialog.disableClose = true;
    this.error.set('');
    try {
      const result = await this.api.write<AutomaticAssignmentResult>(
        'POST',
        this.path,
        { command_key: this.commandKey }
      );
      this.drafts.set(result.drafts);
      this.saved.set(true);
    } catch (error: unknown) {
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
      this.dialog.disableClose = false;
    }
  }
}
