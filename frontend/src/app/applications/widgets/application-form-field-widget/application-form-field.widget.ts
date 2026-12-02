import { Component, Input, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import {
  ApplicationFormField,
  FormFieldType
} from '../../form/application-forms';
import {
  ApplicationAnswer,
  ApplicationsService
} from '../../applications.service';
import { ApplicationSectionChoice } from '../../applications.model';
import { SaveIssue, validationIssue } from '../../form/application-save-error';

@Component({
  selector: 'application-form-field',
  templateUrl: './application-form-field.widget.html',
  standalone: false
})
export class ApplicationFormFieldWidget {
  readonly fieldType = FormFieldType;
  @Input({ required: true }) field!: ApplicationFormField;
  @Input({ required: true }) control!: FormControl<ApplicationAnswer>;
  @Input() issues: SaveIssue[] = [];
  readonly query = signal('');

  constructor(protected applicationsService: ApplicationsService) {}

  get id(): string {
    return 'answer-' + this.field.name;
  }

  get messages(): SaveIssue[] {
    if (this.issues.length) return this.issues;
    return this.control.invalid && this.control.touched
      ? [validationIssue(this.field)]
      : [];
  }

  get describedBy(): string {
    return [
      this.field.description ? this.id + '-help' : '',
      this.messages.length ? this.id + '-error' : ''
    ]
      .filter(Boolean)
      .join(' ');
  }

  get ranked(): ApplicationSectionChoice[] {
    return Array.isArray(this.control.value) ? this.control.value : [];
  }

  get available(): ApplicationSectionChoice[] {
    const selected = new Set(this.ranked.map((section) => section.id));
    return this.applicationsService
      .eligibleSections()
      .filter(
        (section) => !selected.has(section.id) && this.matchesSearch(section)
      );
  }

  get emptySearchMessage(): string {
    switch (this.applicationsService.sectionLoadState()) {
      case 'loading':
        return 'Loading sections…';
      case 'error':
        return 'Course list unavailable';
      default:
        return this.ranked.some((section) => this.matchesSearch(section))
          ? 'Matching sections are already ranked'
          : 'No matching sections';
    }
  }

  private matchesSearch(section: ApplicationSectionChoice): boolean {
    const search = this.query().toLowerCase().replace(/\s+/g, '');
    return this.sectionLabel(section)
      .toLowerCase()
      .replace(/\s+/g, '')
      .includes(search);
  }

  sectionCode(section: ApplicationSectionChoice): string {
    return `${section.subject_code} ${section.course_number}-${section.section_number}`;
  }

  sectionLabel(section: ApplicationSectionChoice): string {
    const instructors = section.instructor_last_names?.join(', ');
    return (
      this.sectionCode(section) +
      (instructors ? ' (' + instructors + ')' : '') +
      ': ' +
      section.title
    );
  }

  choose(section: ApplicationSectionChoice, search: HTMLInputElement): void {
    if (!this.ranked.some((choice) => choice.id === section.id))
      this.setRanking([...this.ranked, section]);
    this.query.set('');
    search.value = '';
  }

  move(index: number, offset: number): void {
    const next = [...this.ranked];
    const target = index + offset;
    if (target < 0 || target >= next.length) return;
    [next[target], next[index]] = [next[index], next[target]];
    this.setRanking(next);
  }

  remove(section: ApplicationSectionChoice): void {
    const next = this.ranked.filter((choice) => choice.id !== section.id);
    this.setRanking(next.length ? next : null);
  }

  setRanking(sections: ApplicationSectionChoice[] | null): void {
    this.control.markAsDirty();
    this.control.markAsTouched();
    this.control.setValue(sections);
  }
}
