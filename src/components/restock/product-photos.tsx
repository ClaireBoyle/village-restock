'use client';
// Whether product photos show in this restock. Gold Class Kitchen hides them (names read faster on a phone
// mid-shift); every other department keeps them. Provided by RestockApp.
import { createContext, useContext } from 'react';

export const ProductPhotos = createContext(true);
export const useProductPhotos = () => useContext(ProductPhotos);
