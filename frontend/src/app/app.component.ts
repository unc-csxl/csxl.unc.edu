import { Component } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  standalone: false
})
export class AppComponent {
  constructor(matIconReg: MatIconRegistry) {
    matIconReg.setDefaultFontSetClass('material-symbols-outlined');
  }
}
