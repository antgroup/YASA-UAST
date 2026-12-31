<?php

function pick($value) {
    if ($value === 'a') {
        return 1;
    } elseif ($value === 'b') {
        return 2;
    } elseif ($value === 'c') {
        return 3;
    } else {
        return 4;
    }
}

function pickWithoutElse($value) {
    if ($value === 'a') {
        return 1;
    } elseif ($value === 'b') {
        return 2;
    } elseif ($value === 'c') {
        return 3;
    }
    return 0;
}

function pickElseIfWithSpace($value) {
    if ($value === 'a') {
        return 1;
    } else if ($value === 'b') {
        return 2;
    } else {
        return 3;
    }
}

function pickAlternativeSyntax($value) {
    if ($value === 'a'):
        return 1;
    elseif ($value === 'b'):
        return 2;
    elseif ($value === 'c'):
        return 3;
    else:
        return 4;
    endif;
}

function pickNoBraces($value) {
    if ($value === 'a') return 1;
    elseif ($value === 'b') return 2;
    else return 3;
}
