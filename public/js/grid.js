    function buildGrid() {
      gridEl.innerHTML = '';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          if (r % 2 === 1) cell.classList.add('row-alt');
          if (c <= 3) cell.classList.add('zone-p1');
          if (c === 3) cell.classList.add('zone-edge-p1');
          if (c >= 16) cell.classList.add('zone-p2');
          if (c === 16) cell.classList.add('zone-edge-p2');
          cell.dataset.row = r;
          cell.dataset.col = c;
          cell.addEventListener('mouseenter', () => previewUltHighlight(r, c));
          cell.addEventListener('touchstart', () => previewUltHighlight(r, c), { passive: true });
          cell.addEventListener('click', () => onCellClick(r, c));
          gridEl.appendChild(cell);
        }
      }
      gridEl.addEventListener('mouseleave', clearUltHighlight);
      highlightCells();
    }

    function highlightCells() {
      gridEl.querySelectorAll('.cell').forEach((cell) => {
        const c = Number(cell.dataset.col);
        const isTowerValid =
          gameMode === 'raid'
            ? Boolean(myTeam) && c <= 3
            : myTeam === 1 ? c <= 3 : myTeam === 2 ? c >= 16 : false;
        const isValid =
          selectedMode === 'walker' ||
          selectedMode === 'bomb' ||
          selectedMode === 'faction_ult' ||
          selectedMode === 'legendary_ult'
            ? Boolean(myTeam)
            : selectedMode === 'sell'
              ? isTowerValid
              : isTowerValid;
        cell.classList.toggle('valid-cell', isValid);
        cell.classList.toggle('sell-zone', selectedMode === 'sell' && isTowerValid);
      });
    }

    function onCellClick(row, col) {
      if (!myTeam) return showErr('Kamu sedang mode Spectator.');
      if (selectedMode === 'bomb') {
        socket.emit('use_bomb', { row, col });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'faction_ult' && activeUltFaction) {
        socket.emit('use_faction_ult', { faction: activeUltFaction, row, col });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'legendary_ult') {
        socket.emit('use_legendary_ult', { row });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'sell') {
        socket.emit('sell_tower', { row, col });
        return;
      }
      if (!selectedMobId) return;
      socket.emit('spawn_unit', {
        mobId: selectedMobId,
        mode: selectedMode,
        row,
        col,
      });
    }

