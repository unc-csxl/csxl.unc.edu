import { Component, Input } from '@angular/core';
import { ApplicationReviewOverview } from '../../hiring.models';
import { MatDialog } from '@angular/material/dialog';

@Component({
  selector: 'application-card',
  templateUrl: './application-card.widget.html',
  styleUrl: './application-card.widget.css',
  standalone: false
})
export class ApplicationCardWidget {
  @Input() item!: ApplicationReviewOverview;

  get positionBadge() {
    const type = this.item.application.type === 'gta' ? 'GTA' : 'UTA';
    const level = this.item.level_options.find(
      (option) => option.id === this.item.desired_level_id
    );
    return level && level.load !== 1 ? `${level.load} ${type}` : type;
  }

  constructor(protected dialog: MatDialog) {}
}
