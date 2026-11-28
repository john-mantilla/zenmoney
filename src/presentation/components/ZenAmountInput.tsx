/**
 * ZenMoney — Reusable Amount Input with Integrated Smart Calculator Numpad
 *
 * Envuelve TextInput de React Native Paper para unificar el ingreso de dinero:
 * - En móvil (Android/iOS): al tocar el campo abre NumpadBottomSheet sin desplegar el teclado nativo.
 * - En Web: permite escribir con teclado físico (con separador de miles) y también ofrece ícono para abrir la calculadora.
 */

import React, { useState } from 'react';
import { Platform, Pressable, View, StyleProp, TextStyle } from 'react-native';
import { TextInput } from 'react-native-paper';
import type { TextInputProps } from 'react-native-paper';
import { formatThousandsInput, parseFormattedAmount } from '@/src/domain/utils/financialMath';
import { NumpadBottomSheet } from './CustomNumpad';
import { useAppTheme } from '../theme';

export interface ZenAmountInputProps {
  /** Valor formateado con separadores de miles (ej: "1.500.000") */
  value: string;
  /** Callback con el nuevo valor formateado */
  onChangeFormatted: (formatted: string) => void;
  /** Etiqueta del campo */
  label?: string;
  /** Placeholder cuando está vacío */
  placeholder?: string;
  /** Modo visual de Paper TextInput */
  mode?: 'outlined' | 'flat';
  /** Título mostrado en el header de la calculadora */
  numpadTitle?: string;
  /** Permite valores negativos (ej. saldo inicial de tarjeta/préstamo) */
  allowNegative?: boolean;
  /** Muestra ícono de calculadora a la derecha (ocultar en campos muy angostos) */
  showCalculatorIcon?: boolean;
  /** Estilos del TextInput */
  style?: StyleProp<TextStyle>;
  /** Deshabilitado */
  disabled?: boolean;
  /** Modo compacto */
  dense?: boolean;
  left?: TextInputProps['left'];
  right?: TextInputProps['right'];
  outlineColor?: string;
  activeOutlineColor?: string;
  underlineColor?: string;
  activeUnderlineColor?: string;
  textColor?: string;
}

export function ZenAmountInput({
  value,
  onChangeFormatted,
  label,
  placeholder = '0',
  mode = 'outlined',
  numpadTitle = 'Ingresar Monto',
  allowNegative = false,
  showCalculatorIcon = true,
  style,
  disabled = false,
  dense = false,
  left,
  right,
  outlineColor,
  activeOutlineColor,
  underlineColor,
  activeUnderlineColor,
  textColor,
}: ZenAmountInputProps) {
  const theme = useAppTheme();
  const [isNumpadVisible, setIsNumpadVisible] = useState(false);
  const [rawExpr, setRawExpr] = useState('');

  const openNumpad = () => {
    if (disabled) return;
    const parsed = parseFormattedAmount(value || '');
    if (!value || (!parsed && value.trim() !== '0')) {
      setRawExpr('');
    } else {
      setRawExpr(String(Math.round(parsed)));
    }
    setIsNumpadVisible(true);
  };

  const handleCloseNumpad = (finalValue?: string) => {
    setIsNumpadVisible(false);
    if (finalValue === undefined || finalValue === '') {
      onChangeFormatted('');
      return;
    }
    if (finalValue === '0' && rawExpr === '') {
      onChangeFormatted('');
      return;
    }
    onChangeFormatted(formatThousandsInput(finalValue, allowNegative));
  };

  const resolvedRight =
    right !== undefined
      ? right
      : showCalculatorIcon
      ? (
          <TextInput.Icon
            icon="calculator-variant-outline"
            color={theme.colors.primary}
            onPress={openNumpad}
            disabled={disabled}
          />
        )
      : undefined;

  const isWeb = Platform.OS === 'web';

  const inputElement = (
    <TextInput
      label={label}
      value={value}
      onChangeText={
        isWeb
          ? (txt) => onChangeFormatted(formatThousandsInput(txt, allowNegative))
          : undefined
      }
      placeholder={placeholder}
      keyboardType="numeric"
      mode={mode}
      dense={dense}
      disabled={disabled}
      editable={isWeb ? !disabled : false}
      showSoftInputOnFocus={isWeb}
      style={style}
      left={left}
      right={resolvedRight}
      outlineColor={outlineColor}
      activeOutlineColor={activeOutlineColor}
      underlineColor={underlineColor}
      activeUnderlineColor={activeUnderlineColor}
      textColor={textColor}
    />
  );

  return (
    <>
      {isWeb ? (
        inputElement
      ) : (
        <Pressable onPress={openNumpad} disabled={disabled}>
          <View pointerEvents="none">{inputElement}</View>
        </Pressable>
      )}

      <NumpadBottomSheet
        visible={isNumpadVisible}
        value={rawExpr}
        onChangeValue={setRawExpr}
        onClose={handleCloseNumpad}
        title={numpadTitle}
        allowNegative={allowNegative}
      />
    </>
  );
}
