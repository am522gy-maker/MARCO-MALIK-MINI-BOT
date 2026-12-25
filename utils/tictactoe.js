"use strict";

/**
 * 3X LEGENDS MINI BOT
 * Tic-Tac-Toe Game Logic
 */

class TicTacToe {
    constructor(playerX, playerO) {
        this.playerX = playerX;
        this.playerO = playerO;
        this.board = Array(9).fill(null);
        this.currentTurn = playerX;
        this.turns = 0;
        this.winner = null;
    }

    turn(isO, index) {
        if (this.winner || this.turns >= 9) return false;

        if (!Number.isInteger(index) || index < 0 || index > 8) {
            return false;
        }

        if (this.board[index] !== null) return false;

        this.board[index] = isO ? "O" : "X";
        this.turns++;

        this.checkWinner();

        if (!this.winner && this.turns < 9) {
            this.currentTurn = isO ? this.playerX : this.playerO;
        }

        return true;
    }

    checkWinner() {
        const winConditions = [
            [0, 1, 2],
            [3, 4, 5],
            [6, 7, 8],
            [0, 3, 6],
            [1, 4, 7],
            [2, 5, 8],
            [0, 4, 8],
            [2, 4, 6]
        ];

        for (const [a, b, c] of winConditions) {
            if (
                this.board[a] &&
                this.board[a] === this.board[b] &&
                this.board[a] === this.board[c]
            ) {
                this.winner = this.board[a] === "X"
                    ? this.playerX
                    : this.playerO;

                return this.winner;
            }
        }

        return null;
    }

    render() {
        return this.board.map((cell, index) =>
            cell || String(index + 1)
        );
    }

    isDraw() {
        return !this.winner && this.turns === 9;
    }
}

module.exports = TicTacToe;
