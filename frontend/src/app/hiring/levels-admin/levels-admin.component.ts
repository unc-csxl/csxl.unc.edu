import { Component, computed, inject } from '@angular/core';
import { HiringService } from '../hiring.service';
import { HiringLevel, HiringLevelClassification } from '../hiring.models';

const classificationOrder: Record<HiringLevelClassification, number> = {
  [HiringLevelClassification.UG]: 0,
  [HiringLevelClassification.MS]: 1,
  [HiringLevelClassification.PHD]: 2,
  [HiringLevelClassification.IOR]: 3
};

@Component({
  selector: 'app-levels-admin',
  templateUrl: './levels-admin.component.html',
  styleUrl: './levels-admin.component.css',
  standalone: false
})
export class LevelsAdminComponent {
  static Route = {
    path: 'levels',
    title: 'Hiring Levels',
    component: LevelsAdminComponent
  };

  private hiring = inject(HiringService);
  readonly displayedColumns = [
    'title',
    'classification',
    'load',
    'salary',
    'catalog'
  ];
  readonly tabs = computed(() => {
    const levels = [...this.hiring.hiringLevels()].sort(
      (a, b) =>
        classificationOrder[a.classification] -
          classificationOrder[b.classification] ||
        a.load - b.load ||
        a.salary - b.salary ||
        a.title.localeCompare(b.title) ||
        (a.id ?? 0) - (b.id ?? 0)
    );
    return [
      { label: 'Active', levels: levels.filter((level) => level.is_active) },
      { label: 'Inactive', levels: levels.filter((level) => !level.is_active) }
    ];
  });
  private readonly catalogs = {
    all: 'All terms',
    legacy: 'Legacy hiring',
    offers: 'Individual offers'
  };
  catalogLabel(level: HiringLevel): string {
    return this.catalogs[level.catalog ?? 'all'];
  }
}
